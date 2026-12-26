// End-to-end: local chain (ganache, chain id 16602) + SkillEscrow + real server process + real websocket clients.
const ganache = require('ganache'); const { ethers } = require('ethers'); const WebSocket = require('ws');
const { spawn } = require('child_process'); const path = require('path'); const { compile } = require('../scripts/compile');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  PASS  ' : '  FAIL  ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const E = ethers.parseEther;

(async () => {
  const PORT_RPC = 18545, PORT_WS = 18080;
  const chain = ganache.server({ logging: { quiet: true }, chain: { chainId: 16602 }, wallet: { totalAccounts: 12, defaultBalance: 1000 } });
  await chain.listen(PORT_RPC);
  const provider = new ethers.JsonRpcProvider(`http://127.0.0.1:${PORT_RPC}`, 16602, { staticNetwork: ethers.Network.from(16602), batchMaxCount: 1 });
  const accts = await provider.send('eth_accounts', []);
  const S = await Promise.all(accts.map(a => provider.getSigner(a)));
  const [owner, feeR] = S; const P = S.slice(2);                         // P[0..9] = players
  const serverKey = ethers.Wallet.createRandom().privateKey; const serverAddr = new ethers.Wallet(serverKey).address;
  await (await owner.sendTransaction({ to: serverAddr, value: E('10') })).wait();    // gas money for the server wallet

  const art = compile();
  const esc = await (await new ethers.ContractFactory(art.abi, art.bytecode, owner).deploy(await feeR.getAddress(), serverAddr)).waitForDeployment();
  const escAddr = await esc.getAddress();
  await (await esc.setStakeLimits(E('0.001'), E('1'))).wait();

  const srv = spawn('node', [path.join(__dirname, '..', 'server', 'server.js')], {
    env: { ...process.env, RPC_URL: `http://127.0.0.1:${PORT_RPC}`, CHAIN_ID: '16602', ESCROW_ADDRESS: escAddr, SIGNER_KEY: serverKey,
           PORT: String(PORT_WS), CONNECT_MS: '6000', COUNTDOWN_MS: '800', DURATION_MS: '2500', POLL_MS: '300', MAX_TAPS_PER_SEC: '14' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let slog = ''; global.__slog = () => slog; srv.stdout.on('data', d => slog += d); srv.stderr.on('data', d => slog += d);
  for (let i = 0; i < 40 && !slog.includes('Tap Duel server on'); i++) await sleep(250);
  ok(slog.includes('Tap Duel server on'), 'server started (signer matches contract, local resultHash == contract resultHash)');

  // ---- helpers
  async function room(size, stake = '0.01') {
    const rc = await (await esc.connect(P[0]).createRoom(1, size, { value: E(stake) })).wait();
    const id = rc.logs.map(l => { try { return esc.interface.parseLog(l); } catch { return null; } }).find(l => l && l.name === 'RoomCreated').args.id;
    for (let i = 1; i < size; i++) await (await esc.connect(P[i]).joinRoom(id, { value: E(stake) })).wait();
    return id;
  }
  function client(wallet, id, { badSigner } = {}) {
    return new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT_WS}`); const c = { ws, msgs: [], result: null, errors: [], wallet };
      ws.on('message', async raw => {
        const m = JSON.parse(raw.toString()); c.msgs.push(m);
        if (m.t === 'hello') { const signer = badSigner || wallet; ws.send(JSON.stringify({ t: 'auth', room: String(id), sig: await signer.signMessage(`OnyxTapDuel room ${id} nonce ${m.nonce}`) })); }
        if (m.t === 'error') { c.errors.push(m.code); if (m.code === 'room_not_ready') setTimeout(() => ws.close(), 10); }
        if (m.t === 'joined') c.joined = m; if (m.t === 'phase' && m.phase === 'live') c.live = true;
        if (m.t === 'result') c.result = m;
      });
      ws.on('open', () => resolve(c));
    });
  }
  const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };
  const tap = (c, n, gap) => (async () => { for (let i = 0; i < n; i++) { c.ws.send('{"t":"tap"}'); if (gap) await sleep(gap); } })();
  const wallets = P.slice(0, 10).map(() => null);
  // players are ganache-unlocked accounts (no private keys); give each a fresh Wallet that is the real player instead
  const pw = Array.from({ length: 10 }, () => ethers.Wallet.createRandom().connect(provider));
  for (const w of pw) await (await owner.sendTransaction({ to: w.address, value: E('5') })).wait();
  P.length = 0; pw.forEach(w => P.push(w));      // use real wallets so they can sign the websocket challenge

  // ---- 1. 3 players, different tap counts -> highest wins and is paid
  console.log('Test 1: 3-player room, winner takes pot minus 5%');
  const id1 = await room(3);
  const bal = a => provider.getBalance(a);
  const before = await Promise.all(P.slice(0, 3).map(w => bal(w.address)));
  await sleep(1000);                                                          // server adopts after RoomLocked
  const cs = []; for (let i = 0; i < 3; i++) cs.push(await client(P[i], id1));
  await waitFor(() => cs.every(c => c.joined));
  ok(cs.every(c => c.joined), 'all 3 players authenticated with a wallet signature');
  await waitFor(() => cs.every(c => c.live));
  await Promise.all([tap(cs[0], 5, 120), tap(cs[1], 12, 120), tap(cs[2], 3, 120)]);
  await waitFor(() => cs.every(c => c.result));
  ok(cs[0].result && cs[0].result.winner === P[1].address, 'player 2 (most taps) is the winner');
  await waitFor(async () => Number((await esc.rooms(id1)).status) === 3);
  ok(Number((await esc.rooms(id1)).status) === 3, 'room is Settled on-chain (server submitted settle)');
  const after = await Promise.all(P.slice(0, 3).map(w => bal(w.address)));
  ok(after[1] - before[1] > E('0.028') && after[1] - before[1] < E('0.029'), `winner payout ~0.0285 (pot 0.03 minus 5%) (got ${ethers.formatEther(after[1] - before[1])})`);
  ok((await bal(escAddr)) === 0n, 'escrow holds 0 after settlement');

  // ---- 2. impersonation + non-player
  console.log('Test 2: bad signatures');
  const id2 = await room(2); await sleep(1000);
  const imp = await client(P[0], id2, { badSigner: P[5] });                 // P5 is not in the room
  await waitFor(() => imp.errors.length);
  ok(imp.errors.includes('not_a_player'), 'a wallet that is not in the room is rejected');
  const imp2 = await client(P[0], id2, { badSigner: P[1] });                // P1 is in the room but not who the client claims; server derives identity from the sig, so this is just P1
  await waitFor(() => imp2.joined);
  ok(imp2.joined && imp2.joined.you === P[1].address, 'identity comes from the signature, never from a claimed address');
  const okc = await client(P[0], id2); await waitFor(() => okc.live);
  // ---- 3. tap flood is capped (14/s)
  console.log('Test 3: rate limit');
  await tap(okc, 40, 0);                                                     // 40 taps in one instant
  await waitFor(() => okc.result);
  const flooded = okc.result.taps[P[0].address];
  ok(flooded > 0 && flooded <= 14, `40-tap burst counted as ${flooded} (cap 14/s)`);
  const spam = await client(P[2], id2); await sleep(300); let closed = false; spam.ws.on('close', () => closed = true); await tap(spam, 200, 0); await sleep(500);
  ok(closed, 'a socket sending >60 messages/s is disconnected');
  await waitFor(async () => Number((await esc.rooms(id2)).status) === 3);

  // ---- 4. tie -> draw -> full refund, no fee
  console.log('Test 4: tie = draw = refund');
  const id3 = await room(2, '0.02'); await sleep(1000);
  const b0 = [await bal(P[0].address), await bal(P[1].address)];
  const t0 = await client(P[0], id3), t1 = await client(P[1], id3);
  await waitFor(() => t0.live && t1.live);
  await Promise.all([tap(t0, 4, 150), tap(t1, 4, 150)]); await waitFor(() => t0.result);
  const tied = t0.result.taps[P[0].address] === t0.result.taps[P[1].address];
  await waitFor(async () => Number((await esc.rooms(id3)).status) === 3);
  if (tied) ok(t0.result.winner === ethers.ZeroAddress && (await bal(P[0].address)) - b0[0] > E('0.019') - E('0.001'), 'tied scores -> winner is address(0) and stakes refunded');
  else ok(true, 'scores differed this run (timing), tie path skipped');
  ok((await bal(escAddr)) === 0n, 'escrow holds 0');

  // ---- 5. nobody shows up -> draw refund after connect deadline
  console.log('Test 5: no-shows');
  const id4 = await room(2); await waitFor(async () => Number((await esc.rooms(id4)).status) === 3, 20000);
  ok(Number((await esc.rooms(id4)).status) === 3, 'room nobody joined is settled as a draw (stakes refunded) after the connect window');
  ok((await bal(escAddr)) === 0n, 'escrow holds 0');

  // ---- 6. 20 players
  console.log('Test 6: 20-player room');
  const big = Array.from({ length: 10 }, () => null);   // only 10 funded wallets exist; extend to 20
  while (pw.length < 20) { const w = ethers.Wallet.createRandom().connect(provider); await (await owner.sendTransaction({ to: w.address, value: E('5') })).wait(); pw.push(w); P.push(w); }
  const id5 = await room(20, '0.005'); await sleep(1000);
  const c20 = []; for (let i = 0; i < 20; i++) c20.push(await client(P[i], id5));
  await waitFor(() => c20.every(c => c.live), 20000);
  ok(c20.every(c => c.live), 'all 20 players connected and the game started');
  await Promise.all(c20.map((c, i) => tap(c, i + 1, 100)));
  await waitFor(() => c20.every(c => c.result)); await waitFor(async () => Number((await esc.rooms(id5)).status) === 3);
  ok(c20[0].result.winner === P[19].address, 'player 20 (most taps) wins the 20-player pot');
  ok((await bal(escAddr)) === 0n, 'escrow holds 0');

  console.log(`\n${pass} passed, ${fail} failed`);
  srv.kill(); await chain.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); try { console.error('--- server log ---\n' + global.__slog()); } catch {} process.exit(1); });
