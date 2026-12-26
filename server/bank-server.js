'use strict';
// Onyx Vault Run judge server, STELLAR TESTNET ONLY. Secret comes from env JUDGE_SECRET.
const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { contract, Keypair, StrKey } = require('@stellar/stellar-sdk');

const CONTRACT = process.env.BANK_ID || 'CAGZQ2P6DQ54DODQ5OJWFBYSTW7EAKFN4EHH4FAARNMIJL6KYMKC333Q';
const RPC = 'https://soroban-testnet.stellar.org';
const PASS = 'Test SDF Network ; September 2015';
const PORT = Number(process.env.BANK_PORT || 8091);
const MULT = [1.2, 1.5, 1.9, 2.4, 3, 3.8, 4.7, 5.8, 7, 8.5, 10.2, 12];
const TURN_MS = 15000;
if (!process.env.JUDGE_SECRET) { console.error('Set JUDGE_SECRET first'); process.exit(1); }
const judge = Keypair.fromSecret(process.env.JUDGE_SECRET);
let client;
const games = new Map();

const send = (g, msg) => { for (const p of g.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
const state = (g) => ({
  t: 'state', started: g.started,
  players: [...g.players.values()].map(p => ({ address: p.address, row: p.row, lane: p.lane, timedOut: p.timedOut, taps: p.taps, status: p.status, score: score(p) })),
  claimed: g.claimed.map(s => [...s])
});
const score = (p) => p.taps > 0 ? p.taps : p.status === 'fell' || !p.row ? 0 : MULT[p.row - 1];

function arm(g, p) {
  clearTimeout(p.timer);
  if (p.status !== 'active') return;
  p.timer = setTimeout(() => { p.status = 'fell'; p.timedOut = true; send(g, state(g)); finish(g); }, TURN_MS);
}

function startTap(g) {
  g.startAt = Date.now() + 3000;
  send(g, { t: 'countdown', seconds: 3 });
  setTimeout(() => { send(g, { t: 'go' }); }, 3000);
  setTimeout(() => { g.players.forEach(p => { p.status = 'done'; }); send(g, state(g)); finish(g); }, g.kind === 'tour' ? 33000 : 13000);
}

// Reaction Duel: best of g.rounds, one GO per round
function startRound(g) {
  g.round++; g.goAt = 0; g.between = false;
  g.players.forEach(p => { p.pick = undefined; });
  send(g, { t: 'round', round: g.round, rounds: g.rounds, history: g.history });
  g.goT = setTimeout(() => { if (!g.over) { g.goAt = Date.now(); send(g, { t: 'go' }); } }, crypto.randomInt(3000, 8000));
  g.wait = setTimeout(() => endRound(g, null), 30000);
}
function endRound(g, winner) {
  if (g.over || g.between) return;
  g.between = true; clearTimeout(g.goT); clearTimeout(g.wait);
  if (winner) winner.taps++;
  g.history.push(winner ? winner.address : null);
  send(g, state(g));
  const done = g.round >= g.goal * 3 || [...g.players.values()].some(p => p.taps >= g.goal);
  send(g, { t: 'round', round: g.round, rounds: g.rounds, history: g.history, ended: true });
  if (!done) return setTimeout(() => { if (!g.over) startRound(g); }, 2500);
  g.players.forEach(p => { p.status = 'done'; });
  send(g, { t: 'result', info: 'Rounds won: ' + [...g.players.values()].map(p => p.taps).join(' vs ') });
  finish(g);
}

// One choice each, then the server decides
function resolve(g) {
  if (g.over) return;
  clearTimeout(g.wait);
  clearInterval(g.tick);
  const all = [...g.players.values()];
  let info = '', dice, mines, color;
  if (g.kind === 'coin') {
    const side = crypto.randomInt(2);
    all[side].taps = 1;
    info = side ? 'Tails: the second player wins' : 'Heads: the room creator wins';
  } else if (g.kind === 'dice') {
    dice = {};
    all.forEach(p => { const d = dice[p.address] = [crypto.randomInt(1, 7), crypto.randomInt(1, 7)]; p.taps = d[0] + d[1]; });
    info = 'Dice totals: ' + all.map(p => p.taps).join(' vs ');
  } else if (g.kind === 'plinko' || g.kind === 'spin') {
    const roll = {
      plinko: () => [50, 20, 10, 5, 2, 1, 2, 5, 10, 20, 50][Array.from({ length: 10 }, () => crypto.randomInt(2)).reduce((a, b) => a + b)],
      spin: () => crypto.randomInt(1, 1001)
    }[g.kind];
    all.forEach(p => { if (p.pick !== undefined) p.taps = roll(); });
    info = 'Results: ' + all.map(p => p.taps).join(' vs ');
  } else if (g.kind === 'number') {
    const n = crypto.randomInt(1, 101);
    all.forEach(p => { if (p.pick !== undefined) p.taps = 101 - Math.abs(p.pick - n); });
    info = 'The number was ' + n;
  } else if (g.kind === 'mines') {
    mines = [...(g.mines || [])];
    info = 'Safe tiles: ' + all.map(p => p.taps || 'none').join(' vs ');
  } else if (g.kind === 'blackjack') {
    info = 'Totals: ' + all.map(p => p.hand > 21 ? 'bust' : p.hand || 0).join(' vs ');
  } else if (g.kind === 'jackpot') {
    const w = all[crypto.randomInt(all.length)];
    w.taps = 1;
    info = 'Jackpot goes to ' + w.address.slice(0, 5);
  } else if (g.kind === 'color') {
    const picked = all.filter(p => p.pick !== undefined);
    if (picked.length === 2) { const w = picked[crypto.randomInt(2)]; w.taps = 1; color = w.pick; }
    info = color === undefined ? 'Both players must pick: stakes returned' : 'Drawn: ' + ['SILVER', 'RUBY', 'GOLD', 'JADE'][color];
  } else if (g.kind === 'aviator') {
    info = (g.crash ? 'Crashed at ' + g.crash.toFixed(2) + 'x. ' : '') + 'Cash-outs: ' + all.map(p => p.taps ? (p.taps / 100).toFixed(2) + 'x' : 'none').join(' vs ');
  } else if (['lms', 'penalty', 'piano'].includes(g.kind)) {
    info = 'Scores: ' + all.map(p => p.taps).join(' vs ');
  } else {
    const [a, b] = all, x = a.pick, y = b.pick;
    if (x === undefined) { if (y !== undefined) b.taps = 1; }
    else if (y === undefined) a.taps = 1;
    else if (x !== y) ((x - y + 3) % 3 === 1 ? a : b).taps = 1;
    const names = ['Rock', 'Paper', 'Scissors'];
    info = (names[x] || 'No pick') + ' vs ' + (names[y] || 'No pick');
  }
  all.forEach(p => { p.status = 'done'; });
  send(g, { t: 'result', info, dice, mines, color, crash: g.kind === 'aviator' ? g.crash : undefined, over: true });
  finish(g);
}

// Dice and Rock Paper Scissors: best of g.rounds (3 or 5), ties count as rounds
function startDuel(g) {
  g.round++; g.between = false;
  g.players.forEach(p => { p.pick = undefined; });
  g.turn = g.kind === 'coin' ? [...g.players.keys()][(g.round - 1) % 2] : undefined; // coin: players take turns
  send(g, { t: 'round', round: g.round, rounds: g.rounds, history: g.history, turn: g.turn });
  // Coin Flip: players take turns to flip. Nobody is flipped or rolled for.
  
  g.wait = setTimeout(() => endDuel(g), 30000);
}
function endDuel(g) {
  if (g.over || g.between) return;
  g.between = true; clearTimeout(g.wait);
  const all = [...g.players.values()], [a, b] = all, x = a.pick, y = b.pick, extra = {};
  let w;
  if (g.kind === 'coin') {
    const flipper = g.players.get(g.turn);
    if (flipper.pick === undefined) w = flipper === a ? b : a;
    else { const side = crypto.randomInt(2); w = all[side]; extra.side = side ? 'TAILS' : 'HEADS'; }
  } else if (g.kind === 'hilo') {
    extra.cards = {};
    const [m, n] = all.map(p => (extra.cards[p.address] = [crypto.randomInt(2, 15), crypto.randomInt(4)])[0]);
    w = m === n ? null : m > n ? a : b;
  } else if (g.kind === 'dice') {
    extra.dice = {};
    all.forEach(p => { if (p.pick !== undefined) extra.dice[p.address] = p.dice; });
    const [m, n] = all.map(p => p.pick === undefined ? 0 : p.dice[0] + p.dice[1]);
    w = m === n ? null : m > n ? a : b;
  } else {
    extra.picks = { [a.address]: x ?? null, [b.address]: y ?? null };
    w = x === y ? null : y === undefined ? a : x === undefined ? b : (x - y + 3) % 3 === 1 ? a : b;
  }
  if (w) w.taps++;
  g.history.push(w ? w.address : null);
  send(g, { t: 'round', round: g.round, rounds: g.rounds, history: g.history, ended: true, ...extra });
  g.idle = all.every(p => p.pick === undefined) ? (g.idle || 0) + 1 : 0;
  if (g.round < g.goal * 3 && g.idle < 3 && !all.some(p => p.taps >= g.goal)) return setTimeout(() => { if (!g.over) startDuel(g); }, 4500);
  all.forEach(p => { p.status = 'done'; });
  send(g, { t: 'result', info: 'Rounds won: ' + all.map(p => p.taps).join(' vs ') });
  finish(g);
}

// Plinko: 5 rounds, one double ball each, most points wins, best single ball breaks a tie
const PLINKO = [12, 8, 5, 3, 2, 1, 1, 1, 2, 3, 5, 8, 12];
function startPlinko(g) {
  g.round++; g.between = false;
  g.players.forEach(p => { p.pick = undefined; });
  send(g, { t: 'round', round: g.round, rounds: 5, players: [...g.players.keys()] });
  g.wait = setTimeout(() => dropPlinko(g), 11000);
}
function dropPlinko(g) {
  if (g.over || g.between) return;
  g.between = true; clearTimeout(g.wait);
  const all = [...g.players.values()], drops = {};
  all.forEach(p => {
    const bits = Array.from({ length: 12 }, () => crypto.randomInt(2)), dbl = p.pick === 1 && !p.doubled;
    if (dbl) p.doubled = true;
    const pts = PLINKO[bits.reduce((a, b) => a + b)] * (dbl ? 2 : 1);
    p.pts = (p.pts || 0) + pts; p.best = Math.max(p.best || 0, pts);
    p.taps = p.pts * 1000 + p.best; // ranking key: points, then best ball
    drops[p.address] = { bits, dbl };
  });
  send(g, { t: 'round', round: g.round, rounds: 5, players: [...g.players.keys()], ended: true, drops });
  setTimeout(() => {
    if (g.over) return;
    if (g.round < 5) return startPlinko(g);
    all.forEach(p => { p.status = 'done'; });
    send(g, { t: 'result', info: 'Points: ' + all.map(p => p.pts).join(' vs ') });
    finish(g);
  }, 6000);
}

// Memory Duel: survival. 3 pads, one more each round, 9 pads. A wrong pad or time out eliminates; last one standing wins.
function startMemory(g) {
  g.round++; g.between = false;
  g.seq = g.seq || [crypto.randomInt(9), crypto.randomInt(9)];
  g.seq.push(crypto.randomInt(9));
  g.players.forEach(p => { p.at = 0; if (g.round === 1) { p.alive = true; p.cleared = 0; } });
  send(g, { t: 'round', round: g.round, seq: g.seq, alive: [...g.players.values()].filter(p => p.alive).length });
  g.wait = setTimeout(() => endMemory(g), (g.round === 1 ? 8000 : 3000) + g.seq.length * 1600);
}
function endMemory(g) {
  if (g.over || g.between) return;
  g.between = true; clearTimeout(g.wait);
  const all = [...g.players.values()];
  all.forEach(p => { if (p.alive && p.at < g.seq.length) p.alive = false; });
  const alive = all.filter(p => p.alive).length;
  if (alive > 1 && g.round < 30) return setTimeout(() => { if (!g.over) startMemory(g); }, 2000);
  all.forEach(p => { p.status = 'done'; });
  send(g, { t: 'result', info: 'Rounds cleared: ' + all.map(p => p.cleared).join(' vs '), over: true });
  finish(g);
}

// Blackjack Duel: 3 players, own double deck each, target 30, 15s to hit or stand
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
function total30(hand) {
  let sum = 0, aces = 0;
  for (const c of hand) { if (c.rank === 'A') { sum += 11; aces++; } else sum += Math.min(10, parseInt(c.rank, 10) || 10); }
  while (sum > 30 && aces--) sum -= 10;
  return sum;
}
function deal(p) {
  if (!p.deck.length) return;
  const n = p.deck.splice(crypto.randomInt(p.deck.length), 1)[0];
  p.hand.push({ rank: RANKS[n % 13], suit: Math.floor(n / 13) % 4 });
}
function startBlackjack(g) {
  g.players.forEach(p => {
    p.deck = Array.from({ length: 104 }, (_, i) => i); p.hand = []; deal(p); deal(p);
    to(p, { t: 'result', info: 'Hit or stand', hand: p.hand, order: [...g.players.keys()] });
  });
  g.players.forEach(p => { if (total30(p.hand) === 30) stand(g, p); });
  g.wait = setTimeout(() => { g.players.forEach(p => { if (p.pick === undefined) stand(g, p); }); }, 17000);
}
function stand(g, p) {
  if (g.over || p.pick !== undefined) return;
  const t = total30(p.hand);
  p.pick = 0; p.status = 'done';
  p.taps = t > 30 ? 0 : t * 10 + (p.hand.length === 2 && t === 30 ? 5 : 0);
  if (![...g.players.values()].every(x => x.pick !== undefined)) return;
  clearTimeout(g.wait);
  const hands = Object.fromEntries([...g.players.values()].map(x => [x.address, x.taps]));
  send(g, { t: 'result', info: 'Hands are in', over: true, hands });
  finish(g);
}

// Tap Tournament: knockout bracket of 6s duels (2 players: a final; 4: two semis then a final)
function startTour(g) {
  const ids = [...g.players.keys()];
  g.left = ids; g.round = 0; g.rounds = ids.length === 4 ? 2 : 1;
  tourRound(g);
}
function tourRound(g) {
  g.round++; g.live = false;
  g.pairs = []; for (let i = 0; i < g.left.length; i += 2) g.pairs.push([g.left[i], g.left[i + 1]]);
  g.count = {}; g.reach = {};
  g.left.forEach(a => { g.count[a] = 0; g.reach[a] = 0; });
  send(g, { t: 'round', round: g.round, rounds: g.rounds, pairs: g.pairs });
  setTimeout(() => { g.live = true; g.startAt = Date.now(); }, 2500);
  setTimeout(() => {
    g.live = false;
    const winners = g.pairs.map(([a, b]) => {
      const d = g.count[a] - g.count[b] || g.reach[b] - g.reach[a]; // most taps, then reached first
      return d > 0 ? a : d < 0 ? b : [a, b][crypto.randomInt(2)];
    });
    const dead = g.round === g.rounds && !g.count[g.pairs[0][0]] && !g.count[g.pairs[0][1]];
    send(g, { t: 'round', round: g.round, rounds: g.rounds, pairs: g.pairs, ended: true, winners, taps: g.count });
    if (g.round < g.rounds) { g.left = winners; return setTimeout(() => tourRound(g), 3500); }
    g.players.forEach(p => { p.status = 'done'; p.taps = !dead && p.address === winners[0] ? 1 : 0; });
    send(g, { t: 'result', info: dead ? 'No taps in the final: stakes returned' : 'Champion decided', over: true });
    finish(g);
  }, 9000);
}

// Aether Cipher Arena: guess 0-100 in 10s. Timeouts go first, then duplicates, then the farthest. Last one wins.
function startAether(g) {
  g.round++; g.between = false; g.target = crypto.randomInt(101);
  g.players.forEach(p => { p.pick = undefined; if (g.round === 1) p.alive = true; });
  send(g, { t: 'round', round: g.round, players: [...g.players.keys()], alive: [...g.players.values()].filter(p => p.alive).map(p => p.address) });
  g.wait = setTimeout(() => endAether(g), 12000);
}
function endAether(g) {
  if (g.over || g.between) return;
  g.between = true; clearTimeout(g.wait);
  const alive = [...g.players.values()].filter(p => p.alive), diff = p => p.pick === undefined ? 101 : Math.abs(p.pick - g.target);
  const late = alive.filter(p => p.pick === undefined), dup = alive.filter(p => p.pick !== undefined && alive.filter(x => x.pick === p.pick).length > 1);
  const max = Math.max(...alive.map(diff)), far = alive.filter(p => diff(p) === max);
  const out = late.length && late.length < alive.length ? late : dup.length && dup.length < alive.length ? dup : far.length < alive.length ? far : [];
  out.forEach(p => { p.alive = false; });
  send(g, { t: 'round', round: g.round, ended: true, target: g.target, guesses: Object.fromEntries(alive.map(p => [p.address, p.pick ?? null])) });
  const left = alive.filter(p => p.alive);
  setTimeout(() => {
    if (g.over) return;
    if (left.length > 1 && g.round < 30) return startAether(g);
    g.players.forEach(p => { p.status = 'done'; p.taps = left.length === 1 && p === left[0] ? 1 : 0; });
    send(g, { t: 'result', info: left.length === 1 ? 'Champion decided' : 'Still tied: stakes returned', over: true });
    finish(g);
  }, 6000);
}

// Piano Royale: the server owns the tile chart and judges every tap. Empty stamina eliminates.
const PIANO_MAX = 90;
function pianoChart() {
  const tiles = []; let t = 1.6, lane = -1;
  while (t < PIANO_MAX) {
    const speed = Math.min(1.45, 0.72 + 0.01 * Math.floor(t / 2.2)), gap = 0.5 / (speed * speed);
    lane = lane < 0 ? crypto.randomInt(4) : (lane + 1 + crypto.randomInt(3)) % 4;
    t += gap;
    tiles.push({ id: tiles.length, at: +(t + 1).toFixed(3), lane, gold: crypto.randomInt(100) < 22, travel: +(1.3 / (speed * speed)).toFixed(3) });
  }
  return tiles;
}
function startPiano(g) {
  g.chart = pianoChart(); g.t0 = Date.now() + 3000;
  g.players.forEach(p => Object.assign(p, { alive: true, score: 0, streak: 0, stamina: 100, done: new Set() }));
  send(g, { t: 'round', chart: g.chart, players: [...g.players.keys()] });
  g.beat = setInterval(() => judgePiano(g), 100);
}
function judgePiano(g) {
  if (g.over) return clearInterval(g.beat);
  const now = (Date.now() - g.t0) / 1000, all = [...g.players.values()], before = all.filter(p => p.alive);
  before.forEach(p => g.chart.forEach(c => {
    if (c.at + 0.55 >= now || p.done.has(c.id)) return;
    p.done.add(c.id); p.streak = 0; p.stamina = Math.max(0, p.stamina - 12);
  }));
  before.forEach(p => { if (p.stamina <= 0) p.alive = false; });
  const alive = all.filter(p => p.alive);
  send(g, { t: 'result', info: 'Playing', board: Object.fromEntries(all.map(p => [p.address, [p.score, p.stamina, p.alive]])) });
  if (alive.length > 1 && now < PIANO_MAX + 1) return;
  clearInterval(g.beat);
  // last one standing; otherwise the best score among those who were still in
  const pool = alive.length ? alive : before, top = Math.max(...pool.map(p => p.score));
  all.forEach(p => { p.status = 'done'; p.taps = pool.includes(p) && (pool.length === 1 || p.score === top) ? 1 : 0; });
  send(g, { t: 'result', info: 'Match over', over: true });
  finish(g);
}

// Last Man Standing: the server runs the arena (20 ticks a second). 5 rounds of 22s.
const LMS_R = 1.18, LMS_DT = 0.05, LMS_START = [[0, 0], [-2, 0], [2, -2], [1, 1], [-1, -1]];
const hexAt = (q, r) => ({ x: LMS_R * Math.sqrt(3) * (q + r * 0.5), z: LMS_R * 1.5 * r });
function startLms(g) {
  g.tiles = [];
  for (let q = -3; q <= 3; q++) for (let r = Math.max(-3, -q - 3); r <= Math.min(3, -q + 3); r++)
    g.tiles.push({ ...hexAt(q, r), ring: Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)), s: 0, t: 0 });
  [...g.players.values()].forEach((p, i) => Object.assign(p, hexAt(...LMS_START[i]), { y: 0, vx: 0, vy: 0, vz: 0, yaw: 0, alive: true, ix: 0, iz: 0, jump: 0, dash: 0, cool: 0, coyote: 0.16 }));
  g.round = 1; g.left = 22; g.waveIn = 1.6; g.shrink = 7.6; g.wait3 = 3;
  g.beat = setInterval(() => tickLms(g), LMS_DT * 1000);
}
function lmsWave(g) {
  const safe = g.tiles.filter(t => t.s === 0), sudden = [...g.players.values()].filter(p => p.alive).length <= 2 || safe.length <= 4;
  if (safe.length <= 1) return;
  for (let i = safe.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [safe[i], safe[j]] = [safe[j], safe[i]]; }
  if (sudden) safe.sort((a, b) => b.ring - a.ring);
  const n = Math.min(safe.length - 1, sudden ? 2 : 3 + Math.floor(g.round * 0.8));
  safe.slice(0, n).forEach(t => { t.s = 1; t.t = sudden ? 2.4 : Math.max(2.45, 3 - (g.round - 1) * 0.14); });
}
function tickLms(g) {
  if (g.over) return clearInterval(g.beat);
  const dt = LMS_DT, all = [...g.players.values()];
  if (g.wait3 > 0) { g.wait3 -= dt; return lmsSend(g); }
  g.tiles.forEach(t => { if (t.s === 1 && (t.t -= dt) <= 0) t.s = 2; });
  const sudden = all.filter(p => p.alive).length <= 2 || g.tiles.filter(t => t.s < 2).length <= 3;
  if (sudden) g.shrink = Math.max(1.25, g.shrink - 0.52 * dt);
  g.left -= dt;
  if ((g.waveIn -= dt) <= 0) { g.waveIn = sudden ? 2.1 : Math.max(2.15, 3 - g.round * 0.14); lmsWave(g); }
  all.filter(p => p.alive).forEach(p => {
    const grounded = p.y === 0, mag = Math.hypot(p.ix, p.iz);
    p.cool -= dt; p.dash -= dt; p.jump -= dt;
    if (p.dash <= 0) {
      const k = mag > 0.05 ? Math.min(1, mag) / mag : 0, tx = p.ix * k * 3.6, tz = p.iz * k * 3.6;
      const dx = tx - p.vx, dz = tz - p.vz, d = Math.hypot(dx, dz), step = (k ? (grounded ? 18 : 7.5) : (grounded ? 14 : 2.4)) * dt;
      if (d > step) { p.vx += dx / d * step; p.vz += dz / d * step; } else { p.vx = tx; p.vz = tz; }
      if (k) p.yaw = Math.atan2(p.ix, p.iz);
    }
    if (p.jump > 0 && (grounded || p.coyote > 0)) { p.vy = 6.4; p.y = 0.001; p.coyote = 0; p.jump = 0; }
    const held = p.y <= 0.45 && p.y >= -0.55 && g.tiles.some(t => t.s < 2 && Math.hypot(p.x - t.x, p.z - t.z) <= LMS_R * 0.96);
    if (held && p.vy <= 0 && p.y <= 0.14) { p.y = 0; p.vy = 0; p.coyote = 0.16; }
    else { p.coyote -= dt; p.vy -= 17.5 * dt; }
    const rad = Math.hypot(p.x, p.z);
    if (sudden && p.y >= -0.35 && rad > g.shrink) { p.vx -= p.x / rad * 8.5 * dt; p.vz -= p.z / rad * 8.5 * dt; }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < -7.5) p.alive = false;
  });
  const alive = all.filter(p => p.alive);
  let winner = alive.length === 1 ? alive[0] : null, over = alive.length <= 1;
  if (!over && g.left <= 0) {
    if (g.round < 5) { g.round++; g.left = 22; lmsWave(g); }
    else { over = true; winner = alive.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]; }
  }
  lmsSend(g);
  if (!over) return;
  clearInterval(g.beat);
  all.forEach(p => { p.status = 'done'; p.taps = p === winner ? 1 : 0; });
  send(g, { t: 'result', info: winner ? 'Last one standing' : 'All fell together: stakes returned', over: true });
  finish(g);
}
function lmsSend(g) {
  const f = v => Math.round(v * 100) / 100;
  send(g, { t: 'result', info: 'Round ' + g.round + ' of 5', arena: { round: g.round, left: f(g.left), tiles: g.tiles.map(t => t.s).join(''),
    ids: [...g.players.keys()], runners: [...g.players.values()].map(p => [f(p.x), f(p.y), f(p.z), f(p.yaw), p.alive ? 1 : 0]) } });
}

function move(g, p, m) {
  if (!g.started || g.over || p.status !== 'active') return;
  if (g.kind === 'reaction') {
    // First press after GO wins; pressing early loses your turn
    if (m.t !== 'pick' || g.between || p.pick !== undefined) return;
    p.pick = 0;
    if (g.goAt) endRound(g, p);
    else if ([...g.players.values()].every(x => x.pick !== undefined)) endRound(g, null);
    return;
  }
  if (g.kind === 'mines') {
    const v = m.value;
    if (m.t !== 'pick' || p.pick !== undefined || !Number.isInteger(v) || v < 0 || v > 25) return;
    if (!g.mines) { g.mines = new Set(); while (g.mines.size < 5) g.mines.add(crypto.randomInt(25)); }
    p.open = p.open || new Set();
    if (v === 25) { if (!p.open.size) return; p.pick = 0; }
    else {
      if (p.open.has(v)) return;
      const safe = !g.mines.has(v);
      if (safe) p.open.add(v);
      p.taps = safe ? p.open.size : 0;
      if (!safe || p.open.size === 20) p.pick = 0;
      to(p, { t: 'result', info: safe ? p.taps + ' safe tiles' : 'You hit a mine', tile: v, safe });
    }
    if ([...g.players.values()].every(x => x.pick !== undefined)) resolve(g);
    return;
  }
  if (g.kind === 'memory') {
    if (m.t !== 'pick' || g.between || !p.alive || p.at >= g.seq.length || !Number.isInteger(m.value) || m.value < 0 || m.value > 8) return;
    if (m.value === g.seq[p.at]) p.at++;
    else p.alive = false;
    if (p.alive && p.at === g.seq.length) p.cleared++;
    p.taps = p.cleared * 1000 + p.at; // ranking key: rounds cleared, then progress
    if ([...g.players.values()].every(x => !x.alive || x.at === g.seq.length)) endMemory(g);
    return;
  }
  // Color Pool: two players hold different colors, the draw is between those two
  if (g.kind === 'color') {
    const all = [...g.players.values()];
    if (m.t !== 'pick' || p.pick !== undefined || ![0, 1, 2, 3].includes(m.value) || all.some(x => x.pick === m.value)) return;
    p.pick = m.value;
    send(g, { t: 'result', info: 'A color is locked', locks: Object.fromEntries(all.filter(x => x.pick !== undefined).map(x => [x.address, x.pick])) });
    if (all.every(x => x.pick !== undefined)) resolve(g);
    return;
  }
  if (g.kind === 'blackjack') {
    if (m.t !== 'pick' || p.pick !== undefined || ![1, 2].includes(m.value)) return;
    if (m.value === 2) return stand(g, p);
    deal(p);
    to(p, { t: 'result', info: 'Hand ' + total30(p.hand), hand: p.hand, order: [...g.players.keys()] });
    if (total30(p.hand) >= 30) stand(g, p);
    return;
  }
  if (g.kind === 'aether') {
    if (m.t !== 'pick' || g.between || !p.alive || p.pick !== undefined || !Number.isInteger(m.value) || m.value < 0 || m.value > 100) return;
    p.pick = m.value;
    if ([...g.players.values()].every(x => !x.alive || x.pick !== undefined)) endAether(g);
    return;
  }
  if (g.kind === 'piano') {
    const now = (Date.now() - g.t0) / 1000;
    if (m.t !== 'pick' || !p.alive || now < 0 || ![0, 1, 2, 3].includes(m.value)) return;
    // the window leans late to allow for network delay
    const c = g.chart.find(c => c.lane === m.value && !p.done.has(c.id) && now >= c.at - 0.35 && now <= c.at + 0.55);
    if (c) {
      p.done.add(c.id); p.streak++;
      const perfect = Math.abs(now - c.at) <= 0.25;
      p.score += Math.round((perfect ? 1200 : 850) * (c.gold ? 1.5 : 1) * (1 + Math.min(3, p.streak * 0.02)));
      p.stamina = Math.min(100, p.stamina + (perfect ? 3.5 : 2));
    } else if (now > 1.6) {
      p.streak = 0; p.stamina = Math.max(0, p.stamina - 7);
    }
    return;
  }
  if (g.kind === 'lms') {
    const v = m.value;
    if (m.t !== 'pick' || !p.alive || g.wait3 > 0) return;
    if (v === 'jump') p.jump = 0.14;
    else if (v === 'dash' && p.cool <= 0) {
      const len = Math.hypot(p.ix, p.iz), dx = len > 0.08 ? p.ix / len : Math.sin(p.yaw), dz = len > 0.08 ? p.iz / len : Math.cos(p.yaw);
      p.vx = dx * 7.4; p.vz = dz * 7.4; if (p.y === 0) { p.vy = 1.9; p.y = 0.001; } p.dash = 0.24; p.cool = 1.15;
    } else if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)) {
      p.ix = Math.max(-1, Math.min(1, v[0])); p.iz = Math.max(-1, Math.min(1, v[1]));
    }
    return;
  }
  if (g.kind === 'plinko') {
    if (m.t !== 'pick' || g.between || p.pick !== undefined || ![0, 1].includes(m.value)) return;
    p.pick = m.value;
    if ([...g.players.values()].every(x => x.pick !== undefined)) dropPlinko(g);
    return;
  }
  if (['rps', 'dice', 'hilo', 'coin'].includes(g.kind)) {
    if (g.kind === 'coin' && (p.address !== g.turn)) return;
    if (m.t !== 'pick' || g.between || p.pick !== undefined || !(g.kind === 'rps' ? [0, 1, 2] : [0]).includes(m.value)) return;
    p.pick = m.value;
    if (g.kind === 'coin') return endDuel(g);
    if (g.kind === 'dice') { p.dice = [crypto.randomInt(1, 7), crypto.randomInt(1, 7)]; send(g, { t: 'result', info: 'Rolled', rolled: { [p.address]: p.dice } }); }
    if ([...g.players.values()].every(x => x.pick !== undefined)) endDuel(g);
    return;
  }
  if (['coin', 'dice', 'rps', 'number', 'plinko', 'spin'].includes(g.kind)) {
    const v = m.value;
    const max = g.kind === 'rps' ? 2 : g.kind === 'number' ? 100 : 0;
    const min = g.kind === 'number' ? 1 : 0;
    if (m.t !== 'pick' || p.pick !== undefined || !Number.isInteger(v) || v < min || v > max) return;
    p.pick = v;
    if ([...g.players.values()].every(x => x.pick !== undefined)) resolve(g);
    return;
  }
  if (['blackjack', 'jackpot'].includes(g.kind)) {
    const v = m.value;
    if (m.t !== 'pick' || p.pick !== undefined || !Number.isInteger(v)) return;
    if (g.kind === 'blackjack') {
      if (v === 1) {
        p.hand = (p.hand || 0);
        const card = Math.min(10, crypto.randomInt(1, 14));
        if (card === 1 && p.hand + 11 <= 21) { p.hand += 11; p.soft = true; } else p.hand += card;
        if (p.hand > 21 && p.soft) { p.hand -= 10; p.soft = false; }
        if (p.hand > 21) p.pick = 0;
        if (p.ws.readyState === 1) p.ws.send(JSON.stringify({ t: 'result', info: 'Your total: ' + p.hand + (p.hand > 21 ? ' (bust)' : '') }));
      } else p.pick = 0;
      p.taps = p.hand <= 21 ? p.hand || 0 : 0;
    } else {
      const max = 0;
      if (v < (max ? 1 : 0) || v > max) return;
      p.pick = v;
    }
    if ([...g.players.values()].every(x => x.pick !== undefined)) resolve(g);
    return;
  }
  if (['lms', 'penalty', 'color', 'piano', 'aviator'].includes(g.kind)) {
    const v = m.value;
    if (m.t !== 'pick' || p.pick !== undefined || !Number.isInteger(v) || v < 0 || v > 999999) return;
    if (g.kind === 'color') { if (v > 3) return; p.pick = v; }
    else if (g.kind === 'aviator') { p.pick = 1; p.taps = Math.floor(g.mult * 100); to(p, { t: 'result', info: 'Cashed out', cashed: p.taps / 100 }); }
    else if (g.kind === 'lms') {
      if (v > 2) return;
      if (v === crypto.randomInt(3)) p.pick = 0;
      else if (++p.taps === 10) p.pick = 0;
      to(p, { t: 'result', info: 'Rounds survived: ' + p.taps + (p.pick === 0 ? ' (finished)' : '') });
    } else if (g.kind === 'penalty') {
      if (v > 2) return;
      const goal = v !== crypto.randomInt(3);
      if (goal) p.taps++;
      p.shots = (p.shots || 0) + 1;
      if (p.shots === 5) p.pick = 0;
      to(p, { t: 'result', info: (goal ? 'GOAL! ' : 'Saved. ') + p.taps + ' from ' + p.shots + ' shots' });
    } else {
      const right = v === p.key;
      if (right) p.taps++;
      p.key = crypto.randomInt(4);
      to(p, { t: 'prompt', key: p.key, score: p.taps });
    }
    if ([...g.players.values()].every(x => x.pick !== undefined)) resolve(g);
    return;
  }
  if (g.kind === 'tour') {
    const now = Date.now(), a = p.address;
    p.recent = p.recent.filter(t => now - t < 1000);
    if (m.t !== 'tap' || !g.live || !g.left.includes(a) || p.recent.length >= 14) return;
    p.recent.push(now); g.count[a]++; g.reach[a] = now - g.startAt;
    return send(g, { t: 'result', info: 'Tapping', taps: g.count });
  }
  if (g.kind === 'tap' || g.kind === 'tour') {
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
    p.lane = lane;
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
  const winner = top.length > 1 ? undefined : top[0].address;
  // Single-match games: play again until someone has g.goal wins. Pay once, at the end.
  if (!['vault', 'tap', 'coin', 'reaction', 'dice', 'rps', 'hilo'].includes(g.kind)) {
    if (winner) g.wins[winner] = (g.wins[winner] || 0) + 1;
    const tally = all.map(p => g.wins[p.address] || 0), lead = Math.max(...tally);
    if (lead < g.goal && g.match < g.goal * 3) {
      send(g, { t: 'series', wins: g.wins, target: g.goal, winner: winner || null });
      return setTimeout(() => nextMatch(g), 4000);
    }
    const leaders = all.filter(p => (g.wins[p.address] || 0) === lead);
    return pay(g, lead && leaders.length === 1 ? leaders[0].address : undefined);
  }
  return pay(g, winner);
}

function nextMatch(old) {
  const g = { kind: old.kind, stake: old.stake, size: old.size, rounds: old.goal, goal: old.goal, wins: old.wins, match: old.match + 1,
    round: 0, history: [], chainId: old.chainId, started: true, over: false, startAt: 0,
    broken: MULT.map(() => crypto.randomInt(5)), claimed: MULT.map(() => new Set()),
    players: new Map([...old.players.values()].map(p => [p.address, { address: p.address, row: 0, taps: 0, recent: [], status: 'active', ws: p.ws, timer: null }])) };
  live.delete(old); live.add(g);
  g.players.forEach(p => { if (p.ws.game === old) p.ws.game = g; });
  play(g);
}

async function pay(g, winner) {
  send(g, { t: 'settling' });
  try {
    let hash;
    for (let i = 0; hash === undefined; i++) {
      try { hash = await chain(() => client.settle({ id: g.chainId, winner })); }
      catch (e) { if (i === 2) throw e; await new Promise(r => setTimeout(r, 3000)); }
    }
    send(g, { t: 'done', winner: winner || null, hash });
  } catch (e) {
    console.error('settle failed', String(g.chainId), e.message);
    send(g, { t: 'error', note: 'Payout failed. Stakes can be refunded after 10 minutes' });
  }
}

// One judge transaction at a time, so sequence numbers never collide
let queue = Promise.resolve();
function chain(build) {
  const run = queue.then(async () => (await (await build()).signAndSend()).sendTransactionResponse.hash);
  queue = run.catch(() => {});
  return run;
}
const KINDS = ['vault', 'tap', 'coin', 'dice', 'rps', 'plinko', 'spin', 'reaction', 'mines', 'hilo', 'blackjack', 'jackpot', 'tour', 'memory', 'lms', 'penalty', 'color', 'piano', 'aviator', 'aether'];
const rooms = new Map(), sockets = new Set();
let nextId = BigInt(Date.now());
const listing = () => ({ t: 'rooms', rooms: [...rooms.values()].filter(r => r.open).map(r => ({ code: r.code, game: r.kind, stake: r.stake, joined: r.seats.length, size: r.size })) });
const tell = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const publish = () => sockets.forEach(ws => tell(ws, listing()));

const live = new Set();
async function begin(r) {
  rooms.delete(r.code); publish();
  const g = {
    kind: r.kind, stake: r.stake, size: r.size, rounds: r.rounds || 3, goal: r.rounds || 3, wins: {}, match: 1, round: 0, history: [], chainId: nextId++, started: false, over: false, startAt: 0,
    broken: MULT.map(() => crypto.randomInt(5)), claimed: MULT.map(() => new Set()),
    players: new Map(r.seats.map(ws => [ws.address, { address: ws.address, row: 0, taps: 0, recent: [], status: 'active', ws, timer: null }]))
  };
  r.seats.forEach(ws => { ws.game = g; });
  live.add(g);
  send(g, { t: 'locking' });
  try {
    await chain(() => client.lock({ id: g.chainId, players: [...g.players.keys()], stake: BigInt(r.stake) * 10000000n }));
  } catch (e) {
    console.error('lock failed', e.message);
    r.seats.forEach(ws => { ws.game = null; });
    return send(g, { t: 'error', note: 'Could not lock stakes. Check every balance and stake limit', left: true });
  }
  g.started = true;
  play(g);
}

// Start one match of the series
function play(g) {
  send(g, { t: 'start', game: g.kind });
  if (g.kind === 'tour') startTour(g);
    else if (g.kind === 'tap') startTap(g);
  else if (g.kind === 'vault') g.players.forEach(p => arm(g, p));
  else {
    if (g.kind === 'reaction') startRound(g);
    else if (['rps', 'dice', 'hilo', 'coin'].includes(g.kind)) startDuel(g);
    else if (g.kind === 'plinko') startPlinko(g);
    else if (g.kind === 'memory') startMemory(g);
    else if (g.kind === 'aether') startAether(g);
    else if (g.kind === 'piano') startPiano(g);
    else if (g.kind === 'lms') startLms(g);
    else if (g.kind === 'blackjack') startBlackjack(g);
    else if (g.kind === 'color') g.wait = setTimeout(() => resolve(g), 14000);
    else g.wait = setTimeout(() => resolve(g), 30000);
  }
  send(g, state(g));
  setup(g);
}

const to = (p, m) => tell(p.ws, m);
// Extra setup for games that show something or run on a clock
function setup(g) {
  const all = [...g.players.values()];
  if (g.kind === 'aviator') {
    clearTimeout(g.wait);
    const crash = Math.min(20, 0.97 / (1 - crypto.randomInt(1000000) / 1000000)), start = Date.now();
    g.mult = 1;
    g.tick = setInterval(() => {
      g.mult = Math.exp((Date.now() - start) / 8000);
      if (g.mult >= crash || all.every(p => p.pick !== undefined)) { g.crash = crash; return resolve(g); }
      send(g, { t: 'mult', value: g.mult.toFixed(2) });
    }, 200);
  }
}

function leave(ws) {
  const r = ws.room;
  ws.room = null;
  if (!r || !rooms.has(r.code)) return;
  r.seats = r.seats.filter(x => x !== ws);
  if (!r.seats.length) rooms.delete(r.code);
  publish();
}
function sit(ws, r) {
  leave(ws);
  if (r.seats.some(x => x.address === ws.address)) throw new Error('This wallet is already in the room');
  ws.room = r; ws.game = null; r.seats.push(ws);
  tell(ws, { t: 'waiting', code: r.code, game: r.kind, joined: r.seats.length, size: r.size });
  if (r.seats.length === r.size) begin(r); else publish();
}

const web = http.createServer((req, res) => res.end('bank server ok'));
web.listen(PORT);
new WebSocketServer({ server: web, maxPayload: 1024 }).on('connection', (ws) => {
  sockets.add(ws);
  ws.nonce = 'onyx:' + crypto.randomBytes(16).toString('hex');
  tell(ws, { t: 'hello', nonce: ws.nonce });
  tell(ws, listing());
  ws.on('close', () => { sockets.delete(ws); leave(ws); });
  ws.on('message', async (raw) => {
    try {
      const m = JSON.parse(raw);
      if (m.t === 'auth') {
        const acct = (await client.account({ player: m.address })).result;
        const key = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(acct.session));
        if (!key.verify(Buffer.from(ws.nonce), Buffer.from(m.sig, 'base64'))) throw new Error('Deposit once in this browser to sign in');
        ws.address = m.address;
        tell(ws, { t: 'ready' });
        live.forEach(g => {
          if (g.over) return live.delete(g);
          const p = g.players.get(ws.address);
          if (!p) return;
          p.ws = ws; ws.game = g;
          if (g.started) { tell(ws, { t: 'start', game: g.kind }); tell(ws, state(g)); if (p.key !== undefined) tell(ws, { t: 'prompt', key: p.key, score: p.taps }); }
        });
        return;
      }
      if (!ws.address) throw new Error('Connect and deposit first');
      const busy = ws.game && !ws.game.over;
      if (m.t === 'again') {
        const g = ws.game;
        if (!g || !g.over) throw new Error('No finished round to replay');
        if (Number((await client.account({ player: ws.address })).result.balance) < g.stake * 1e7) throw new Error('Game balance too low. Deposit first');
        let r = g.next && rooms.get(g.next);
        if (!r) {
          r = { code: crypto.randomBytes(4).toString('hex').toUpperCase(), kind: g.kind, stake: g.stake, size: g.size, rounds: g.goal, open: false, seats: [] };
          rooms.set(r.code, r); g.next = r.code;
          g.players.forEach(p => { if (p.address !== ws.address) tell(p.ws, { t: 'rematch', code: r.code }); });
        }
        sit(ws, r); ws.game = r.seats.length < r.size ? g : ws.game;
        return;
      }
      const afford = async (stake) => { if (Number((await client.account({ player: ws.address })).result.balance) < stake * 1e7) throw new Error('Game balance too low. Deposit first'); };
      if ((m.t === 'create' || m.t === 'join') && busy) {
        // Show the round that is still open instead of only refusing
        if (ws.game.started) { tell(ws, { t: 'start', game: ws.game.kind }); tell(ws, state(ws.game)); }
        else tell(ws, { t: 'locking' });
        return;
      }
      if (m.t === 'create') {
        const size = m.game === 'tour' ? (Number(m.size) >= 4 ? 4 : 2) : m.game === 'blackjack' ? 3 : ['coin', 'rps', 'dice', 'hilo', 'color'].includes(m.game) ? 2 : Number(m.size);
        if (!KINDS.includes(m.game) || ![10, 50, 100].includes(m.stake) || ![2, 3, 4, 5].includes(size)) throw new Error('Bad room settings');
        const r = { code: crypto.randomBytes(4).toString('hex').toUpperCase(), kind: m.game, stake: m.stake, size, rounds: [3, 5].includes(Number(m.rounds)) ? Number(m.rounds) : 3, open: m.open === true, seats: [] };
        rooms.set(r.code, r);
        await afford(m.stake);
        const old = ws.game;
        sit(ws, r);
        if (old) old.players.forEach(p => { if (p.address !== ws.address) tell(p.ws, { t: 'rematch', code: r.code }); });
      } else if (m.t === 'join') {
        const r = rooms.get(String(m.code).toUpperCase());
        if (!r) throw new Error('Room not found or already started');
        await afford(r.stake);
        if (!rooms.has(r.code)) throw new Error('Room already started');
        sit(ws, r);
      } else if (m.t === 'leave') { leave(ws); ws.game = null; }
      else if (busy && ['jump', 'cashout', 'tap', 'pick'].includes(m.t)) move(ws.game, ws.game.players.get(ws.address), m);
    } catch (e) {
      tell(ws, { t: 'error', note: e.message.slice(0, 160) });
    }
  });
});

(async () => {
  client = await contract.Client.from({
    contractId: CONTRACT, rpcUrl: RPC, networkPassphrase: PASS,
    publicKey: judge.publicKey(), ...contract.basicNodeSigner(judge, PASS)
  });
  console.log('Bank server on :' + PORT);
})().catch(e => { console.error(e.message); process.exit(1); });
