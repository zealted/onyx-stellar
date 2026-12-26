#!/usr/bin/env node
/* OnyxCapital live games server (paper money).
 *
 *  - Real-time presence ("N players online").
 *  - Matchmaking: players queue per game + stake + table size. The table starts when full, or after FILL_AFTER_MS
 *    with 2+ humans waiting (smaller table). One human alone gets {solo:true}: the client plays bots locally.
 *  - Every match gets a shared seed so all clients can run the same deterministic round.
 *  - Settlement: pots contain only human stakes. Each human reports their own score; the highest score wins the
 *    pot minus the fee. Ties, or nobody reporting, refund everyone. Payouts never exceed the pot, so a false
 *    score can only move paper money between players in that pot, never create it.
 *  - Paper-money play has NO country restrictions. Region rules (REAL_MONEY_BLOCKED / REAL_MONEY_ALLOWED) only apply to real-money mode.
 *  - Real-money / live betting is NOT handled here. LIVE_BETTING must stay off until licensed.
 *
 *  Run:  PORT=8080 node server/game-server.js
 *  Env:  SUPABASE_URL, SUPABASE_ANON_KEY  -> verify sign-in tokens (otherwise guests are accepted unless REQUIRE_AUTH=1)
 *        ALLOWED_ORIGINS=https://yoursite.netlify.app,...   FILL_AFTER_MS=12000   FEE_PCT=5
 */
'use strict';
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 8080;
const MIN_TABLE_SECONDS = +process.env.MIN_TABLE_SECONDS || 30;
const FEE_PCT = process.env.FEE_PCT !== undefined ? +process.env.FEE_PCT : 5;
const FILL_AFTER_MS = +process.env.FILL_AFTER_MS || 12000;
const RESULT_TIMEOUT_MS = +process.env.RESULT_TIMEOUT_MS || 45000;
const MIN_STAKE = 0.01, MAX_STAKE = +process.env.MAX_STAKE || 100000;
const ALLOWED = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const REQUIRE_AUTH = process.env.REQUIRE_AUTH === '1';
// Real-money play can only ever be enabled together with a country gate. Paper-money play has NO country restrictions.
const LIVE_BLOCKED_COUNTRIES = (process.env.LIVE_BLOCKED_COUNTRIES || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
const LIVE_ALLOWED_COUNTRIES = (process.env.LIVE_ALLOWED_COUNTRIES || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
const countryOf = req => String(req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || req.headers['x-country-code'] || req.headers['x-appengine-country'] || '').toUpperCase();
const liveAllowedIn = cc => !LIVE_BLOCKED_COUNTRIES.includes(cc) && (!LIVE_ALLOWED_COUNTRIES.length || LIVE_ALLOWED_COUNTRIES.includes(cc));
const LIVE_BETTING = false; // paused until licensed; there is deliberately no code path that enables it
const BOT_NAMES = ['Nova', 'Kira', 'ZedPlays', 'Mara', 'Orion', 'Lex', 'Tunde', 'Ada', 'Chidi', 'Bolu', 'Zee', 'Ife', 'Kenzo', 'Amara', 'Dayo', 'Sade'];

const r2 = x => Math.round(x * 100) / 100;
const id = n => crypto.randomBytes(n).toString('hex');
const clients = new Map();     // clientId -> client
const queues = new Map();      // key -> { game, stake, size, waiting: [client], timer }
const matches = new Map();     // matchId -> match
const board = new Map();       // player name -> { net, wins, games, verified } (today, UTC)
let boardDay = new Date().toISOString().slice(0, 10);
const recentFeed = [];
const REAL_MONEY_BLOCKED = (process.env.REAL_MONEY_BLOCKED || 'US,GB,FR,NL,AU,CN,SG,KR,HK').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const REAL_MONEY_ALLOWED = (process.env.REAL_MONEY_ALLOWED || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean); // optional allow-list; empty = use the block list
const ledger = new Map();      // pid -> [{ matchId, amount, game, t }]  (in memory; cleared on ack or after 24h)
const stats = { matches: 0, settled: 0, refunded: 0, started: Date.now() };

// Server-held wallet (needs a verified sign-in). Off unless WALLET_DB is set, e.g. WALLET_DB=/var/data/wallet.db
const WALLET = process.env.WALLET_DB !== undefined ? require('./wallet').createWallet(process.env.WALLET_DB || './wallet.db') : null;
const tokenCache = new Map();
async function userOfToken(token) {
  if (!token) return null;
  const hit = tokenCache.get(token); if (hit && hit.exp > Date.now()) return hit.u;
  const u = await verifyToken(token); if (u) { tokenCache.set(token, { u, exp: Date.now() + 60000 }); if (tokenCache.size > 2000) tokenCache.clear(); }
  return u;
}
function readJson(req, max = 2048) { return new Promise(res => { let b = ''; req.on('data', d => { b += d; if (b.length > max) { req.destroy(); res(null); } }); req.on('end', () => { try { res(JSON.parse(b || '{}')); } catch (e) { res(null); } }); }); }
async function verifyToken(token) {
  if (process.env.ONYX_TEST_AUTH === '1' && /^test:[\w-]+:[\w-]+$/.test(String(token))) { const [, uid, name] = token.split(':'); return { uid, name }; } // tests only, never set in production
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!token || !url || !key) return null;
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: key, Authorization: 'Bearer ' + token } });
    if (!r.ok) return null;
    const u = await r.json();
    const name = (u.user_metadata && (u.user_metadata.username || u.user_metadata.full_name)) || (u.email || '').split('@')[0] || 'player';
    return { uid: u.id, name: String(name).slice(0, 20) };
  } catch (e) { return null; }
}

function topBoard() {
  const day = new Date().toISOString().slice(0, 10); if (day !== boardDay) { board.clear(); recentFeed.length = 0; boardDay = day; }
  return [...board.entries()].sort((a, b) => b[1].net - a[1].net).slice(0, 10).map(([name, v]) => ({ name, net: r2(v.net), wins: v.wins, games: v.games, verified: v.verified }));
}
function broadcast(msg, except) { for (const c of clients.values()) if (c.ready && c !== except) send(c, msg); }
function send(c, msg) { try { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg)); } catch (e) { /* ignore */ } }
const cleanName = s => String(s || 'Player').replace(/[^\w .\-]/g, '').trim().slice(0, 20) || 'Player';
const cleanGame = s => (/^[a-z0-9][a-z0-9_-]{1,40}$/.test(String(s)) ? String(s) : null);

function presence() {
  const byGame = {};
  for (const c of clients.values()) { if (c.game) byGame[c.game] = (byGame[c.game] || 0) + 1; }
  const queued = {};
  for (const q of queues.values()) queued[q.game] = (queued[q.game] || 0) + q.waiting.length;
  return { type: 'presence', online: clients.size, byGame, queued };
}
setInterval(() => { const lb = { type: 'board', top: topBoard() }; for (const c of clients.values()) if (c.ready) send(c, lb); }, 20000).unref();
setInterval(() => { const cut = Date.now() - 864e5; for (const [k, l] of ledger) { const f = l.filter(x => x.t > cut); f.length ? ledger.set(k, f) : ledger.delete(k); } }, 600000).unref();
setInterval(() => { const p = presence(); for (const c of clients.values()) send(c, p); }, 4000).unref();

function leaveQueue(c) {
  if (!c.queueKey) return;
  const q = queues.get(c.queueKey); c.queueKey = null;
  if (!q) return;
  q.waiting = q.waiting.filter(x => x !== c);
  if (!q.waiting.length) { clearTimeout(q.timer); queues.delete(q.key); }
  else broadcastQueue(q);
}
function broadcastQueue(q) { for (const c of q.waiting) send(c, { type: 'queue', have: q.waiting.length, size: q.size, fillIn: Math.max(0, q.deadline - Date.now()) }); }

function startMatch(q) {
  clearTimeout(q.timer); queues.delete(q.key);
  let humans = q.waiting.splice(0, q.size);
  for (const h of humans) h.queueKey = null;
  const mid = id(8), charged = {};   // charged: client id -> server balance after the entry fee
  const requeueRest = () => { if (q.waiting.length) { const rest = q.waiting.slice(); q.waiting.length = 0; rest.forEach(h => { h.queueKey = null; enqueue(h, q.game, q.stake, q.size, q.scoreCap, q.duration); }); } };
  if (WALLET && humans.length >= 2) {
    const ok = [];
    for (const h of humans) {
      const r = h.uid ? WALLET.debit(h.uid, q.stake, 'table_entry', mid) : { ok: false, error: 'auth' };
      if (r.ok) { charged[h.id] = r.balance; ok.push(h); }
      else send(h, { type: 'error', code: r.error === 'insufficient' ? 'insufficient' : 'auth', message: r.error === 'insufficient' ? 'Not enough balance for this entry.' : 'Sign in to join paid tables.' });
    }
    if (ok.length < 2) {
      for (const h of ok) { const r = WALLET.credit(h.uid, q.stake, 'table_refund', mid); send(h, { type: 'error', code: 'table_cancelled', message: 'The table could not start, your entry was refunded.', balance: r.balance }); }
      return requeueRest();
    }
    humans = ok;
  }
  const players = humans.map(h => ({ id: h.id, name: h.name, bot: false, pid: h.pid }));
  const solo = players.length < 2; // alone at the table: the client plays it against bots locally, nothing to settle
  const pot = solo ? 0 : r2(q.stake * players.length), net = r2(pot * (1 - FEE_PCT / 100));
  const COUNTDOWN = 4000, timed = !!q.duration && !solo, startsAt = Date.now() + COUNTDOWN, endsAt = timed ? startsAt + q.duration * 1000 : 0;
  const m = { id: mid, wallet: !!WALLET && humans.length >= 2, timed, startsAt, endsAt, live: {}, game: q.game, stake: q.stake, size: players.length, seed: id(16), players, pot, net, fee: r2(pot - net), solo, scoreCap: q.scoreCap, reports: {}, done: false, t0: Date.now() };
  if (m.wallet) { m.uids = {}; m.base = {}; for (const h of humans) { m.uids[h.id] = h.uid; m.base[h.id] = charged[h.id]; } }
  stats.matches++;
  const pub = players.map(p => ({ id: p.id, name: p.name, bot: p.bot }));
  const info = { type: 'match', timed, startsAt, endsAt, duration: q.duration || 0, id: m.id, game: m.game, stake: m.stake, size: m.size, seats: q.size, seed: m.seed, pot: m.pot, net: m.net, fee: m.fee, solo, players: pub };
  if (!solo) {
    matches.set(m.id, m);
    if (timed) {
      m.timer = setTimeout(() => settle(m, true), endsAt - Date.now() + 8000);
      m.board = setInterval(() => { if (m.done) return clearInterval(m.board); const msg = { type: 'tboard', id: m.id, scores: m.live, left: Math.max(0, m.endsAt - Date.now()) }; for (const p of m.players) { const c = clients.get(p.id); if (c) send(c, msg); } }, 1500);
    } else m.timer = setTimeout(() => settle(m, true), RESULT_TIMEOUT_MS);
  }
  for (const h of humans) { if (!solo) h.matchId = m.id; send(h, m.wallet ? Object.assign({}, info, { charged: true, balance: charged[h.id] }) : info); }
  requeueRest();
}

function enqueue(c, game, stake, size, scoreCap, duration) {
  leaveQueue(c);
  const key = `${game}|${stake}|${size}|${duration || 0}`;
  let q = queues.get(key);
  if (!q) { q = { key, game, stake, size, scoreCap, duration, waiting: [], deadline: Date.now() + FILL_AFTER_MS }; q.timer = setTimeout(() => startMatch(q), FILL_AFTER_MS); queues.set(key, q); }
  q.waiting.push(c); c.queueKey = key; c.game = game;
  if (q.waiting.length >= size) startMatch(q); else broadcastQueue(q);
}

// Winner = highest self-reported score among humans. Ties, or nobody reporting, refund everyone (no fee).
// A player who never reports forfeits if someone else did. Payouts always sum to <= pot, so scores can only
// move paper money between the players of one pot.
function settle(m, timedOut) {
  if (m.done) return; m.done = true; clearTimeout(m.timer); clearInterval(m.board);
  if (m.timed) for (const p of m.players) if (m.reports[p.id] === undefined && m.live[p.id] !== undefined) m.reports[p.id] = m.live[p.id];
  const humans = m.players;
  const entries = Object.entries(m.reports);
  const payouts = {}; let winner = null, refunded = false;
  if (!entries.length) refunded = true;
  else {
    const top = Math.max(...entries.map(([, v]) => v));
    const leaders = entries.filter(([, v]) => v === top);
    if (leaders.length > 1) refunded = true; else winner = leaders[0][0];
  }
  if (refunded) for (const p of humans) payouts[p.id] = m.stake; else payouts[winner] = m.net;
  const scores = {}; for (const [k, v] of entries) scores[k] = v;
  for (const p of humans) { const amt = payouts[p.id]; if (amt && p.pid && m.timed && !m.wallet) { const l = ledger.get(p.pid) || []; l.push({ matchId: m.id, amount: amt, game: m.game, t: Date.now() }); ledger.set(p.pid, l); } }
  const msg = { type: 'settled', id: m.id, winner, refunded, timedOut: !!timedOut, payouts, scores, players: m.players.map(p => ({ id: p.id, name: p.name, bot: p.bot })) };
  const balances = {};
  if (m.wallet) for (const p of humans) { const uid = m.uids[p.id], amt = payouts[p.id]; balances[p.id] = amt ? WALLET.credit(uid, amt, refunded ? 'table_refund' : 'table_payout', m.id).balance : WALLET.balance(uid); }
  for (const p of humans) { const c = clients.get(p.id); if (c) { send(c, m.wallet ? Object.assign({}, msg, { balance: balances[p.id] }) : msg); c.matchId = null; } }
  refunded ? stats.refunded++ : stats.settled++;
  matches.delete(m.id);
}

function onMessage(c, raw) {
  if (raw.length > 4096) return;
  const now = Date.now(); c.rate = (c.rate || []).filter(t => now - t < 5000); if (c.rate.length > 25) return; c.rate.push(now);
  let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || typeof msg.type !== 'string') return;
  if (msg.type === 'ping') return send(c, { type: 'pong', t: msg.t });
  if (!c.ready) return;
  if (msg.type.startsWith('duel_')) return duels.onMessage(c, msg);
  if (msg.type === 'queue') {
    const game = cleanGame(msg.game), stake = r2(+msg.stake), size = Math.max(2, Math.min(8, msg.size | 0 || 6));
    if (msg.live) return send(c, { type: 'error', code: liveAllowedIn(c.country) ? 'live_paused' : 'live_region', message: liveAllowedIn(c.country) ? 'Real-money play is paused until licensing. Paper-money tables are open to everyone.' : 'Real-money play is not available in your country. Paper-money tables are open to everyone.' });
    if (!game || !(stake >= MIN_STAKE && stake <= MAX_STAKE)) return send(c, { type: 'error', code: 'bad_request', message: 'Invalid game or stake.' });
    if (c.matchId) return send(c, { type: 'error', code: 'in_match', message: 'Finish your current match first.' });
    const scoreCap = Math.min(1e9, Math.max(1, +msg.scoreCap || 1e6));
    const duration = msg.duration ? Math.max(MIN_TABLE_SECONDS, Math.min(900, msg.duration | 0)) : 0;
    if (WALLET) {
      if (!c.uid) return send(c, { type: 'error', code: 'auth', message: 'Sign in to join paid tables.' });
      const b = WALLET.balance(c.uid);
      if (b === null) return send(c, { type: 'error', code: 'no_wallet', message: 'Open your wallet first, then join a table.' });
      if (b < stake) return send(c, { type: 'error', code: 'insufficient', message: 'Not enough balance for this entry.' });
    }
    return enqueue(c, game, stake, size, scoreCap, duration);
  }
  if (msg.type === 'leave') return leaveQueue(c);
  if (msg.type === 'ack') { if (!c.pid) return; const l = (ledger.get(c.pid) || []).filter(x => x.matchId !== String(msg.matchId)); l.length ? ledger.set(c.pid, l) : ledger.delete(c.pid); return; }
  if (msg.type === 'join') { const g = cleanGame(msg.game); if (g && !c.queueKey && !c.matchId) c.game = g; return; }
  if (msg.type === 'feed') {
    // everyone can play paper-money games anywhere; this only powers the live ticker + daily leaderboard
    const game = cleanGame(msg.game), net = r2(+msg.net);
    if (!game || !isFinite(net) || Math.abs(net) < 0.01 || Math.abs(net) > 1e6) return;
    if (now - (c.lastFeed || 0) < 4000) return; c.lastFeed = now;
    const day = new Date().toISOString().slice(0, 10); if (day !== boardDay) { board.clear(); recentFeed.length = 0; boardDay = day; }
    const row = board.get(c.name) || { net: 0, wins: 0, games: 0, verified: false };
    row.net += net; row.games++; if (net > 0) row.wins++; row.verified = row.verified || c.verified; board.set(c.name, row);
    const ev = { type: 'feed', name: c.name, game, net, t: now }; recentFeed.push(ev); if (recentFeed.length > 30) recentFeed.shift();
    return broadcast(ev, c);
  }
  if (msg.type === 'score') {
    const m = matches.get(String(msg.matchId)); if (!m || m.done || !m.timed || !m.players.some(p => p.id === c.id)) return;
    const t = Date.now(); if (t < m.startsAt - 500 || t > m.endsAt + 8000) return;
    const sc = m.wallet && c.uid ? r2(WALLET.balance(c.uid) - m.base[c.id]) : +msg.score; if (!isFinite(sc) || sc < -m.scoreCap || sc > m.scoreCap) return;
    m.live[c.id] = Math.round(sc * 100) / 100; return;
  }
  if (msg.type === 'result') {
    const m = matches.get(String(msg.matchId)); if (!m || m.done) return;
    if (!m.players.some(p => p.id === c.id) || m.reports[c.id] !== undefined) return;
    const score = m.wallet && c.uid ? r2(WALLET.balance(c.uid) - m.base[c.id]) : +msg.score; if (!isFinite(score) || score < (m.timed ? -m.scoreCap : 0) || score > m.scoreCap) return;
    m.reports[c.id] = score;
    if (m.players.every(p => m.reports[p.id] !== undefined || p.left)) settle(m, false);
  }
}

async function walletHttp(req, res, cors) {
  const out = (code, obj) => { res.writeHead(code, cors); res.end(JSON.stringify(obj)); };
  if (!WALLET) return out(404, { error: 'wallet_disabled' });
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const u = await userOfToken(tok); if (!u) return out(401, { error: 'sign_in_required' });
  try {
    if (req.method === 'GET' && req.url === '/wallet') return out(200, { balance: WALLET.balance(u.uid), history: WALLET.history(u.uid, 20) });
    const body = await readJson(req); if (!body) return out(400, { error: 'bad_json' });
    if (req.url === '/wallet/link') return out(200, WALLET.link(u.uid, body.balance));
    if (req.url === '/wallet/sync') { if (WALLET.balance(u.uid) === null) return out(409, { error: 'link_first' }); return out(200, WALLET.sync(u.uid, body.balance)); }
  } catch (e) { return out(500, { error: 'wallet_error' }); }
  out(404, { error: 'not_found' });
}
const { aiChat } = require('./ai-proxy');
async function aiHttp(req, res, cors) {
  const out = (code, obj) => { res.writeHead(code, cors); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return out(405, { error: 'post_only' });
  const body = await readJson(req, 40000); if (!body) return out(400, { error: 'bad_json' });
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = tok ? await userOfToken(tok) : null;
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const r = await aiChat({ body, user, ip }); out(r.status, r.body);
}
const stellarRelay = require('./stellar-relay').createRelay({ allowed: ALLOWED }); // Stellar passkey relayer proxy
const xlmHttp = require('./xlm').createXlm({ wallet: WALLET, userOfToken, readJson }); // optional: off unless XLM_POT_SECRET is set
const duels = require('./duel').createDuels({ send, clients, wallet: WALLET, feePct: FEE_PCT, id, r2 });
const server = http.createServer((req, res) => {
  const o = req.headers.origin;
  const cors = { 'Access-Control-Allow-Origin': ALLOWED.length ? (ALLOWED.includes(o) ? o : ALLOWED[0]) : '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (req.url.startsWith('/wallet')) return walletHttp(req, res, cors);
  if (xlmHttp && req.url.startsWith('/xlm')) return xlmHttp(req, res, cors);
  if (req.url.split('?')[0] === '/api/ai/chat') return aiHttp(req, res, cors);
  if (req.url.split('?')[0] === '/api/send') return stellarRelay(req, res, cors);
  if (req.url === '/health') { res.writeHead(200, cors); return res.end(JSON.stringify({ ok: true, live_betting: LIVE_BETTING })); }
  if (req.url === '/region') {
    // Paper-money games are open to everyone. Only the (currently paused) real-money mode is region-limited.
    const cc = String(req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || req.headers['x-country-code'] || '').toUpperCase().slice(0, 2) || null;
    const known = !!cc && /^[A-Z]{2}$/.test(cc) && cc !== 'XX';
    const realMoneyAllowed = LIVE_BETTING && known && (REAL_MONEY_ALLOWED.length ? REAL_MONEY_ALLOWED.includes(cc) : !REAL_MONEY_BLOCKED.includes(cc));
    res.writeHead(200, cors); return res.end(JSON.stringify({ country: cc, paperAllowed: true, realMoneyAllowed }));
  }
  if (req.url === '/stats') { res.writeHead(200, cors); return res.end(JSON.stringify({ ...presence(), ...stats, openMatches: matches.size })); }
  res.writeHead(404, cors); res.end('{}');
});
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192, verifyClient: ({ origin }) => !ALLOWED.length || !origin || ALLOWED.includes(origin) });

wss.on('connection', (ws, req) => {
  const c = { id: id(6), ws, country: countryOf(req), ready: false, name: 'Player', alive: true };
  clients.set(c.id, c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', async d => {
    const raw = String(d);
    if (!c.ready) {
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      if (!m || m.type !== 'hello') return;
      const auth = await userOfToken(m.token);
      if (!auth && REQUIRE_AUTH) { send(c, { type: 'error', code: 'auth', message: 'Sign in to play.' }); return ws.close(); }
      c.name = auth ? auth.name : cleanName(m.name); c.uid = auth ? auth.uid : null; c.verified = !!auth; c.ready = true; c.pid = /^[\w-]{8,64}$/.test(String(m.pid || '')) ? String(m.pid) : null;
      const owed = c.pid ? (ledger.get(c.pid) || []) : [];
      if (owed.length) setTimeout(() => send(c, { type: 'claims', items: owed }), 300);
      if (c.pid) for (const m of matches.values()) {
        const seat = m.timed && !m.done && m.players.find(p => p.pid === c.pid);
        if (seat) { clients.delete(c.id); c.id = seat.id; clients.set(c.id, c); c.matchId = m.id; seat.left = false; c.resume = m; }
      }
      send(c, { type: 'welcome', id: c.id, name: c.name, verified: c.verified, feePct: FEE_PCT, fillAfterMs: FILL_AFTER_MS, liveBetting: LIVE_BETTING, liveAllowedHere: LIVE_BETTING && liveAllowedIn(c.country), country: c.country || null, wallet: WALLET ? { enabled: true, balance: c.uid ? WALLET.balance(c.uid) : null } : { enabled: false } });
      if (c.resume) { const m = c.resume; c.resume = null; send(c, { type: 'resume', id: m.id, game: m.game, stake: m.stake, startsAt: m.startsAt, endsAt: m.endsAt, scores: m.live, players: m.players.map(p => ({ id: p.id, name: p.name, bot: p.bot })), net: m.net, pot: m.pot, myId: c.id }); }
      return;
      send(c, { type: 'board', top: topBoard(), recent: recentFeed.slice(-8) });
    }
    onMessage(c, raw);
  });
  ws.on('close', () => {
    leaveQueue(c); if (clients.get(c.id) === c) clients.delete(c.id); else return;
    duels.onClose(c);
    if (c.matchId) { const m = matches.get(c.matchId); if (m && !m.done && !m.timed) { m.players.forEach(p => { if (p.id === c.id) p.left = true; }); if (m.players.every(p => m.reports[p.id] !== undefined || p.left)) settle(m, false); } }
  });
});
setInterval(() => { for (const c of clients.values()) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; try { c.ws.ping(); } catch (e) { /* ignore */ } } }, 25000).unref();

if (require.main === module) server.listen(PORT, () => console.log(`Onyx games server on :${PORT} (live betting: ${LIVE_BETTING ? 'ON' : 'paused'})`));
module.exports = { server, stats };
