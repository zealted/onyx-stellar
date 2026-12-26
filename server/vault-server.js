'use strict';
// Onyx Vault Run judge server, STELLAR TESTNET ONLY. Secret comes from env JUDGE_SECRET.
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { contract, Keypair } = require('@stellar/stellar-sdk');

const CONTRACT = process.env.ESCROW_ID || 'CDAHMHINJ7MHKTGCJ2DOM43HDY36J7GFJQEFTWW7PFXYGQ2FZHAASVDN';
const RPC = 'https://soroban-testnet.stellar.org';
const PASS = 'Test SDF Network ; September 2015';
const PORT = Number(process.env.PORT || 8090);
const MULT = [1.2, 1.5, 1.9, 2.4, 3, 3.8, 4.7, 5.8, 7, 8.5, 10.2, 12];
const TURN_MS = 7500;
if (!process.env.JUDGE_SECRET) { console.error('Set JUDGE_SECRET first'); process.exit(1); }
const judge = Keypair.fromSecret(process.env.JUDGE_SECRET);
let client;
const games = new Map();

const send = (g, msg) => { for (const p of g.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
const state = (g) => ({
  t: 'state', started: g.started,
  players: [...g.players.values()].map(p => ({ address: p.address, row: p.row, taps: p.taps, status: p.status, score: score(p) })),
  claimed: g.claimed.map(s => [...s])
});
const score = (p) => p.taps > 0 ? p.taps : p.status === 'fell' || !p.row ? 0 : MULT[p.row - 1];

async function getGame(id, kind) {
  const same = () => { const x = games.get(id); if (x.kind !== kind) throw new Error('This room is playing a different game'); return x; };
  if (games.has(id)) return same();
  const r = (await client.room({ id })).result;
  if (r.done || r.players.length < r.size) throw new Error('Room is not full yet, or already finished');
  if (games.has(id)) return same();
  const g = {
    id, kind, started: false, over: false, startAt: 0,
    broken: MULT.map(() => crypto.randomInt(5)),
    claimed: MULT.map(() => new Set()),
    players: new Map(r.players.map(a => [a, { address: a, row: 0, taps: 0, recent: [], status: 'active', ws: null, timer: null }]))
  };
  if ((kind === 'coin' || kind === 'rps') && r.players.length !== 2) throw new Error('This game needs a 2 player room');
  games.set(id, g);
  return g;
}

function arm(g, p) {
  clearTimeout(p.timer);
  if (p.status !== 'active') return;
  p.timer = setTimeout(() => { p.status = 'fell'; send(g, state(g)); finish(g); }, TURN_MS);
}

function startTap(g) {
  g.startAt = Date.now() + 3000;
  send(g, { t: 'countdown', seconds: 3 });
  setTimeout(() => { send(g, { t: 'go', seconds: 10 }); }, 3000);
  setTimeout(() => { g.players.forEach(p => { p.status = 'done'; }); send(g, state(g)); finish(g); }, 13000);
}

// One choice each, then the server decides
function resolve(g) {
  if (g.over) return;
  clearTimeout(g.wait);
  const all = [...g.players.values()];
  let info = '';
  if (g.kind === 'coin') {
    const side = crypto.randomInt(2);
    all[side].taps = 1;
    info = side ? 'Tails: the second player wins' : 'Heads: the room creator wins';
  } else if (g.kind === 'dice') {
    all.forEach(p => { if (p.pick !== undefined) p.taps = crypto.randomInt(1, 7) + crypto.randomInt(1, 7); });
    info = 'Dice totals: ' + all.map(p => p.taps).join(' vs ');
  } else if (g.kind === 'limbo' || g.kind === 'plinko' || g.kind === 'spin') {
    const roll = {
      limbo: () => Math.round(100 * Math.min(100, 1 / (1 - crypto.randomInt(1000000) / 1000000))) / 100,
      plinko: () => [50, 20, 10, 5, 2, 1, 2, 5, 10, 20, 50][Array.from({ length: 10 }, () => crypto.randomInt(2)).reduce((a, b) => a + b)],
      spin: () => crypto.randomInt(1, 1001)
    }[g.kind];
    all.forEach(p => { if (p.pick !== undefined) p.taps = roll(); });
    info = 'Results: ' + all.map(p => p.taps).join(' vs ');
  } else if (g.kind === 'number') {
    const n = crypto.randomInt(1, 101);
    all.forEach(p => { if (p.pick !== undefined) p.taps = 101 - Math.abs(p.pick - n); });
    info = 'The number was ' + n;
  } else if (g.kind === 'reaction') {
    info = 'Round over';
  } else {
    const [a, b] = all, x = a.pick, y = b.pick;
    if (x === undefined) { if (y !== undefined) b.taps = 1; }
    else if (y === undefined) a.taps = 1;
    else if (x !== y) ((x - y + 3) % 3 === 1 ? a : b).taps = 1;
    const names = ['Rock', 'Paper', 'Scissors'];
    info = (names[x] || 'No pick') + ' vs ' + (names[y] || 'No pick');
  }
  all.forEach(p => { p.status = 'done'; });
  send(g, { t: 'result', info });
  finish(g);
}

function move(g, p, m) {
  if (!g.started || g.over || p.status !== 'active') return;
  if (g.kind === 'reaction') {
    // First press after GO wins; pressing early loses your turn
    if (m.t !== 'pick' || p.pick !== undefined) return;
    p.pick = 0;
    if (g.goAt) { p.taps = 1; resolve(g); }
    else if ([...g.players.values()].every(x => x.pick !== undefined)) resolve(g);
    return;
  }
  if (['coin', 'dice', 'rps', 'number', 'limbo', 'plinko', 'spin'].includes(g.kind)) {
    const v = m.value;
    const max = g.kind === 'rps' ? 2 : g.kind === 'number' ? 100 : 0;
    const min = g.kind === 'number' ? 1 : 0;
    if (m.t !== 'pick' || p.pick !== undefined || !Number.isInteger(v) || v < min || v > max) return;
    p.pick = v;
    if ([...g.players.values()].every(x => x.pick !== undefined)) resolve(g);
    return;
  }
  if (g.kind === 'tap') {
    const now = Date.now();
    p.recent = p.recent.filter(t => now - t < 1000);
    if (m.t !== 'tap' || now < g.startAt || p.recent.length >= 14) return;
    p.recent.push(now);
    p.taps++;
    return send(g, state(g));
  }
  if (m.t === 'cashout') {
    if (p.row < 2) return;
    p.status = 'cashed';
  } else {
    const lane = m.lane;
    if (!Number.isInteger(lane) || lane < 0 || lane > 4 || g.claimed[p.row].has(lane)) return;
    // Pads lock only in rooms of up to 4, so nobody is left without a safe pad
    if (g.players.size <= 4) g.claimed[p.row].add(lane);
    if (lane === g.broken[p.row]) p.status = 'fell';
    else if (++p.row === MULT.length) p.status = 'cashed';
  }
  arm(g, p);
  send(g, state(g));
  finish(g);
}

async function finish(g) {
  const all = [...g.players.values()];
  if (g.over || all.some(p => p.status === 'active')) return;
  g.over = true;
  all.forEach(p => clearTimeout(p.timer));
  const best = Math.max(...all.map(score));
  // If everyone fell, the furthest row wins
  const rank = best > 0 ? score : (p) => p.row;
  const high = Math.max(...all.map(rank));
  const top = all.filter(p => rank(p) === high);
  if (top.length > 1) return send(g, { t: 'draw', note: 'Stakes can be refunded after the 1 hour timeout' });
  const winner = top[0].address;
  send(g, { t: 'settling', winner });
  try {
    const tx = await client.settle({ id: g.id, winner });
    const sent = await tx.signAndSend();
    send(g, { t: 'paid', winner, hash: sent.sendTransactionResponse.hash });
  } catch (e) {
    console.error('settle failed for room', g.id, e.message);
    send(g, { t: 'error', note: 'Payout failed. Stakes can be refunded after the timeout' });
  }
}

// Lobby: kept in memory, so the list empties when the server restarts
const posted = new Map(); // room id -> { id, game, open, code }
async function info(x) {
  const r = (await client.room({ id: x.id })).result;
  if (r.done || r.players.length >= r.size || Number(r.deadline) * 1000 < Date.now()) return null;
  return { id: x.id, game: x.game, stake: Number(r.stake) / 1e7, joined: r.players.length, size: r.size };
}
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const url = new URL(req.url, 'http://x');
  const reply = (v) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(v)); };
  try {
    if (req.method === 'POST' && url.pathname === '/rooms') {
      let body = '';
      for await (const c of req) { body += c; if (body.length > 500) return req.destroy(); }
      const m = JSON.parse(body), id = Number(m.id);
      if (posted.has(id)) return reply({ error: 'Room already listed' });
      await client.room({ id }).then(t => t.result);
      const x = { id, game: String(m.game).slice(0, 12), open: m.open === true, code: crypto.randomBytes(4).toString('hex').toUpperCase() };
      posted.set(id, x);
      return reply({ code: x.code });
    }
    if (url.pathname === '/rooms') {
      const list = await Promise.all([...posted.values()].filter(x => x.open).slice(-20).map(x => info(x).catch(() => null)));
      return reply(list.filter(Boolean));
    }
    if (url.pathname === '/code') {
      const x = [...posted.values()].find(v => v.code === String(url.searchParams.get('c')).toUpperCase());
      return reply((x && await info(x)) || { error: 'Code not found, or room is full or expired' });
    }
    res.end('vault server ok');
  } catch (e) { reply({ error: 'Lobby request failed' }); }
});
new WebSocketServer({ server, maxPayload: 1024 }).on('connection', (ws) => {
  let g, p;
  ws.on('message', async (raw) => {
    try {
      const m = JSON.parse(raw);
      if (m.t === 'join' && !g) {
        const found = await getGame(Number(m.room), ['tap', 'coin', 'dice', 'rps', 'number', 'limbo', 'plinko', 'spin', 'reaction'].includes(m.game) ? m.game : 'vault');
        const seat = found.players.get(m.address);
        if (!seat || (seat.ws && seat.ws.readyState === 1)) throw new Error('Seat not available');
        g = found; p = seat; p.ws = ws;
        if (!g.started && [...g.players.values()].every(x => x.ws)) {
          g.started = true;
          if (g.kind === 'tap') startTap(g);
          else if (g.kind === 'vault') g.players.forEach(x => arm(g, x));
          else {
            g.wait = setTimeout(() => resolve(g), 30000);
            if (g.kind === 'reaction') setTimeout(() => { if (!g.over) { g.goAt = Date.now(); send(g, { t: 'go' }); } }, crypto.randomInt(3000, 8000));
          }
        }
        send(g, state(g));
      } else if (g && g.over && m.t === 'rematch' && /^[0-9A-F]{8}$/.test(m.code)) {
        g.players.forEach(x => { if (x !== p && x.ws && x.ws.readyState === 1) x.ws.send(JSON.stringify({ t: 'rematch', code: m.code })); });
      } else if (g && (m.t === 'jump' || m.t === 'cashout' || m.t === 'tap' || m.t === 'pick')) move(g, p, m);
    } catch (e) {
      ws.send(JSON.stringify({ t: 'error', note: e.message }));
    }
  });
});

(async () => {
  client = await contract.Client.from({
    contractId: CONTRACT, rpcUrl: RPC, networkPassphrase: PASS,
    publicKey: judge.publicKey(), ...contract.basicNodeSigner(judge, PASS)
  });
  server.listen(PORT, () => console.log('Vault server on :' + PORT));
})().catch(e => { console.error(e.message); process.exit(1); });
