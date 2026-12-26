'use strict';
/**
 * Onyx Tap Duel game server (2-20 players, SkillEscrow on 0G Galileo testnet).
 *
 *  chain  RoomLocked(id) for game label 1  ->  server adopts the room, reads its players
 *  ws     each player proves their wallet (signed challenge), then taps for DURATION_MS
 *  server counts taps with its own clock, rate-limits them, picks the winner (tie / nobody tapped = draw)
 *  chain  server signs resultHash(id, winner) and submits settle(); the signature is also sent to the clients,
 *         so any player can submit it themselves if the server's transaction fails.
 *
 * TRUST MODEL: this server decides who wins. SkillEscrow only lets the signer name a player of that room (or a draw).
 * Testnet / no-value only until the contract is audited and the legal side is cleared.
 */
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { ethers } = require('ethers');

const cfg = {
  rpc: process.env.RPC_URL || 'https://evmrpc-testnet.0g.ai',
  chainId: Number(process.env.CHAIN_ID || 16602),
  escrow: process.env.ESCROW_ADDRESS,
  signerKey: process.env.SIGNER_KEY,
  port: Number(process.env.PORT || 8080),
  origins: (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  gameLabel: Number(process.env.GAME_LABEL || 1),
  connectMs: Number(process.env.CONNECT_MS || 60000),   // how long players have to join the game after the room locks
  countdownMs: Number(process.env.COUNTDOWN_MS || 3000),
  durationMs: Number(process.env.DURATION_MS || 30000),
  maxTapsPerSec: Number(process.env.MAX_TAPS_PER_SEC || 14),
  pollMs: Number(process.env.POLL_MS || 3000),
  maxAdoptAgeSec: Number(process.env.MAX_ADOPT_AGE_SEC || 300), // never start a game for a room locked longer ago than this (restart safety)
};
if (!cfg.escrow || !cfg.signerKey) { console.error('ESCROW_ADDRESS and SIGNER_KEY are required'); process.exit(1); }

const ABI = [
  'event RoomLocked(uint256 indexed id, uint64 lockedAt)',
  'function rooms(uint256) view returns (uint256 stake, uint64 lockedAt, uint8 game, uint8 size, uint8 status, uint16 feeBps)',
  'function playersOf(uint256) view returns (address[])',
  'function resultHash(uint256 id, address winner) view returns (bytes32)',
  'function settle(uint256 id, address winner, bytes sig)',
  'function signer() view returns (address)',
];
const provider = new ethers.JsonRpcProvider(cfg.rpc, cfg.chainId, { staticNetwork: ethers.Network.from(cfg.chainId), batchMaxCount: 1 });
const wallet = new ethers.Wallet(cfg.signerKey, provider);
const escrow = new ethers.Contract(cfg.escrow, ABI, wallet);
const coder = ethers.AbiCoder.defaultAbiCoder();
const STATUS_LOCKED = 2;
const log = (...a) => console.log(new Date().toISOString(), ...a);

// must equal SkillEscrow.resultHash(): keccak256(abi.encode("ONYX_SKILL_RESULT", this, chainid, id, winner))
const resultHash = (id, winner) => ethers.keccak256(coder.encode(
  ['string', 'address', 'uint256', 'uint256', 'address'], ['ONYX_SKILL_RESULT', cfg.escrow, cfg.chainId, id, winner]));

// ---------------------------------------------------------------- transactions (one at a time -> no nonce clashes)
let txChain = Promise.resolve();
const queueTx = (fn) => (txChain = txChain.then(fn, fn));

// ---------------------------------------------------------------- games
/** @type {Map<string, any>} */
const games = new Map();   // key = room id as string

function broadcast(g, msg) {
  const s = JSON.stringify(msg);
  for (const p of g.players.values()) for (const ws of p.sockets) if (ws.readyState === 1) ws.send(s);
}
const presence = (g) => [...g.players.values()].filter(p => p.sockets.size > 0).map(p => p.addr);

async function adopt(id) {
  const key = id.toString();
  if (games.has(key)) return;
  const r = await escrow.rooms(id);
  if (Number(r.status) !== STATUS_LOCKED || Number(r.game) !== cfg.gameLabel) return;
  const head = await provider.getBlock('latest');
  if (head.timestamp - Number(r.lockedAt) > cfg.maxAdoptAgeSec) { log(`room ${key}: locked too long ago, leaving it to refundStuck`); return; }
  if (games.has(key)) return;
  const addrs = await escrow.playersOf(id);
  const g = {
    id, key, phase: 'lobby', players: new Map(addrs.map(a => [a.toLowerCase(), { addr: a, taps: 0, recent: [], sockets: new Set() }])),
    startAt: 0, endAt: 0, result: null, timers: [], ticker: null,
  };
  games.set(key, g);
  log(`room ${key}: adopted, ${addrs.length} players`);
  g.timers.push(setTimeout(() => lobbyDeadline(g), cfg.connectMs));
}

function lobbyDeadline(g) {
  if (g.phase !== 'lobby') return;
  const here = presence(g).length;
  if (here >= 2) beginCountdown(g);
  else { log(`room ${g.key}: only ${here} connected -> draw (refund)`); finish(g, true); }
}

function beginCountdown(g) {
  if (g.phase !== 'lobby') return;
  g.phase = 'countdown';
  g.startAt = Date.now() + cfg.countdownMs;
  g.endAt = g.startAt + cfg.durationMs;
  broadcast(g, { t: 'phase', phase: 'countdown', startAt: g.startAt, endAt: g.endAt, serverNow: Date.now() });
  g.timers.push(setTimeout(() => { g.phase = 'live'; broadcast(g, { t: 'phase', phase: 'live', startAt: g.startAt, endAt: g.endAt, serverNow: Date.now() }); }, g.startAt - Date.now()));
  g.ticker = setInterval(() => broadcast(g, { t: 'state', taps: scores(g), left: Math.max(0, g.endAt - Date.now()), serverNow: Date.now() }), 150);
  g.timers.push(setTimeout(() => finish(g, false), g.endAt - Date.now()));
}

const scores = (g) => Object.fromEntries([...g.players.values()].map(p => [p.addr, p.taps]));

function pickWinner(g) {
  let best = -1, winner = ethers.ZeroAddress, tie = false;
  for (const p of g.players.values()) {
    if (p.taps > best) { best = p.taps; winner = p.addr; tie = false; }
    else if (p.taps === best) tie = true;
  }
  if (best <= 0 || tie) return ethers.ZeroAddress;   // nobody tapped, or tie at the top -> draw, everyone refunded
  return winner;
}

async function finish(g, forceDraw) {
  if (g.phase === 'done') return;
  g.phase = 'done';
  clearInterval(g.ticker); g.timers.forEach(clearTimeout);
  const winner = forceDraw ? ethers.ZeroAddress : pickWinner(g);
  const sig = await wallet.signMessage(ethers.getBytes(resultHash(g.id, winner)));
  g.result = { t: 'result', room: g.key, winner, sig, taps: scores(g), settled: false };
  broadcast(g, g.result);
  log(`room ${g.key}: result winner=${winner} taps=${JSON.stringify(scores(g))}`);
  submitSettle(g, winner, sig);
  setTimeout(() => games.delete(g.key), 10 * 60 * 1000).unref();
}

async function submitSettle(g, winner, sig) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      await queueTx(async () => { const tx = await escrow.settle(g.id, winner, sig); await tx.wait(); });
      g.result.settled = true; broadcast(g, { t: 'settled', room: g.key });
      log(`room ${g.key}: settled on-chain`); return;
    } catch (e) {
      const r = await escrow.rooms(g.id).catch(() => null);
      if (r && Number(r.status) !== STATUS_LOCKED) { g.result.settled = true; broadcast(g, { t: 'settled', room: g.key }); log(`room ${g.key}: already settled`); return; }
      log(`room ${g.key}: settle attempt ${attempt} failed: ${e.shortMessage || e.message}`);
      await new Promise(r2 => setTimeout(r2, 2000 * attempt));
    }
  }
  log(`room ${g.key}: server could not settle; players can submit the signature, or refundStuck after 45 min`);
}

// ---------------------------------------------------------------- chain watcher
let lastBlock = null;
async function poll() {
  try {
    const head = await provider.getBlockNumber();
    if (lastBlock === null) lastBlock = Math.max(0, head - 1500);   // on (re)start look back a little, adopt() filters by age + status
    while (lastBlock < head) {
      const to = Math.min(head, lastBlock + 500);
      const logs = await provider.getLogs({ address: cfg.escrow, fromBlock: lastBlock + 1, toBlock: to, topics: [escrow.interface.getEvent('RoomLocked').topicHash] });
      for (const l of logs) { const id = BigInt(l.topics[1]); await adopt(id).catch(e => log('adopt error', e.message)); }
      lastBlock = to;
    }
  } catch (e) { log('poll error:', e.shortMessage || e.message); }
  setTimeout(poll, cfg.pollMs);
}

// ---------------------------------------------------------------- http + websocket
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, chainId: cfg.chainId, escrow: cfg.escrow, signer: wallet.address, activeGames: games.size }));
  }
  res.writeHead(404); res.end();
});
const wss = new WebSocketServer({ server, maxPayload: 1024 });
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };

wss.on('connection', (ws, req) => {
  const origin = req.headers.origin;
  if (cfg.origins.length && !cfg.origins.includes(origin)) { ws.close(1008, 'origin'); return; }
  const nonce = crypto.randomBytes(16).toString('hex');
  let me = null;       // { g, p } after auth
  let msgCount = 0; const rl = setInterval(() => { msgCount = 0; }, 1000);
  send(ws, { t: 'hello', nonce, serverNow: Date.now(), durationMs: cfg.durationMs });

  ws.on('message', (raw) => {
    if (++msgCount > 60) { ws.close(1008, 'rate'); return; }
    let m; try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'ping') return send(ws, { t: 'pong', serverNow: Date.now() });

    if (m.t === 'auth') {
      if (me) return;
      const g = games.get(String(m.room));
      if (!g) return send(ws, { t: 'error', code: 'room_not_ready', msg: 'Room not ready yet, retry in a few seconds' });
      let who; try { who = ethers.verifyMessage(`OnyxTapDuel room ${g.key} nonce ${nonce}`, String(m.sig)); } catch { who = null; }
      const p = who && g.players.get(who.toLowerCase());
      if (!p) return send(ws, { t: 'error', code: 'not_a_player', msg: 'Signature does not match a player in this room' });
      me = { g, p }; p.sockets.add(ws);
      send(ws, { t: 'joined', room: g.key, you: p.addr, players: [...g.players.values()].map(x => x.addr), here: presence(g),
                 phase: g.phase, startAt: g.startAt, endAt: g.endAt, durationMs: cfg.durationMs, serverNow: Date.now(), taps: scores(g), result: g.result });
      broadcast(g, { t: 'presence', here: presence(g) });
      if (g.phase === 'lobby' && presence(g).length === g.players.size) beginCountdown(g);   // everyone is in -> go
      return;
    }

    if (m.t === 'tap' && me) {
      const { g, p } = me, now = Date.now();
      if (g.phase !== 'live' || now < g.startAt || now > g.endAt) return;
      p.recent = p.recent.filter(ts => now - ts < 1000);
      if (p.recent.length >= cfg.maxTapsPerSec) return;     // human-speed limit, extra taps are ignored
      p.recent.push(now); p.taps++;
    }
  });

  ws.on('close', () => { clearInterval(rl); if (me) { me.p.sockets.delete(ws); broadcast(me.g, { t: 'presence', here: presence(me.g) }); } });
  ws.on('error', () => {});
});

(async () => {
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== cfg.chainId) throw new Error(`RPC is chain ${net.chainId}, expected ${cfg.chainId}`);
  const onchainSigner = await escrow.signer();
  if (onchainSigner.toLowerCase() !== wallet.address.toLowerCase()) throw new Error(`SIGNER_KEY (${wallet.address}) is not the contract's signer (${onchainSigner})`);
  const probe = await escrow.resultHash(1, ethers.ZeroAddress);
  if (probe !== resultHash(1n, ethers.ZeroAddress)) throw new Error('local resultHash does not match the contract: wrong ESCROW_ADDRESS or CHAIN_ID');
  log(`signer ${wallet.address}  balance ${ethers.formatEther(await provider.getBalance(wallet.address))}`);
  server.listen(cfg.port, () => log(`Tap Duel server on :${cfg.port}  escrow ${cfg.escrow}  chain ${cfg.chainId}`));
  poll();
})().catch(e => { console.error('startup failed:', e.message); process.exit(1); });
