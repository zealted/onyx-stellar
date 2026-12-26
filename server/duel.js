'use strict';
/* Head-to-head duels (REBUILT). game-server.js: createDuels({ send, clients, wallet, feePct, id, r2 }) -> { onMessage, onClose }
 * Talks the duel_* protocol of assets/duel-room.js. The server rolls, flips and deals.
 * With a server wallet (WALLET_DB) entries are debited and payouts credited here; otherwise the browser wallet moves. */
const crypto = require('crypto');
const KIND = { 'dice-duel': 'dice', 'coin-flip': 'coin', 'hilo-streak': 'hilo', 'rock-paper-scissors': 'rps', 'spin-battle': 'spin' };
const STAKES = [1, 5, 10, 25], MOVE_MS = 20000, PAUSE_MS = 2300;
const BOTS = ['Nova', 'Kira', 'Orion', 'Mara', 'Lex', 'Ada'];
const rnd = (a, b) => crypto.randomInt(a, b + 1);

function createDuels({ send, clients, wallet, feePct, id, r2 }) {
  const queue = new Map();   // "game:stake" -> client waiting
  const matches = new Map(); // duel id -> match
  const err = (c, message) => send(c, { type: 'duel_error', message });
  const X = m => m.cur === 'xlm';
  const bal = (c, cur) => cur === 'xlm' ? wallet.xbalance(c.uid) : wallet.balance(c.uid);
  const debit = (c, cur, a, ref) => cur === 'xlm' ? wallet.xdebit(c.uid, a, 'duel_entry', ref) : wallet.debit(c.uid, a, 'duel_entry', ref);
  const credit = (c, cur, a, reason, ref) => cur === 'xlm' ? wallet.xcredit(c.uid, a, reason, ref) : wallet.credit(c.uid, a, reason, ref);
  const dequeue = c => { for (const [k, w] of queue) if (w === c) queue.delete(k); };

  function chargeable(c, stake, cur) {
    if (cur === 'xlm' && !wallet) return 'XLM duels are not available on this server.';
    if (!wallet) return null;
    if (!c.uid) return 'Sign in to play paid duels.';
    const b = bal(c, cur); if (b === null) return 'Open your wallet first, then play a duel.';
    if (b < stake) return 'Not enough balance for this entry.';
    return null;
  }

  function start(game, stake, a, b, practice, cur) {
    const m = { id: id(8), cur: cur || 'paper', game, kind: KIND[game], stake, practice, p: [a, b], score: [0, 0], round: 0, moves: [null, null], done: false, timer: null, state: null };
    m.pot = r2(stake * 2); m.net = r2(m.pot * (1 - feePct / 100));
    const rr = X(m) ? (x => Math.round(x * 1e7) / 1e7) : r2; m.pot = rr(stake * 2); m.net = rr(m.pot * (1 - feePct / 100));
    if (!practice && wallet) {
      for (let i = 0; i < 2; i++) { if (m.p[i].bot) continue; const r = debit(m.p[i], m.cur, stake, m.id); if (!r.ok) { for (let j = 0; j < i; j++) if (!m.p[j].bot) credit(m.p[j], m.cur, stake, 'duel_refund', m.id); err(m.p[i], 'Not enough balance for this entry.'); const keep = m.p[1 - i]; if (!keep.bot) { queue.set(game + ':' + stake + ':' + m.cur, keep); send(keep, { type: 'duel_waiting' }); } return; } }
    }
    matches.set(m.id, m);
    m.p.forEach((c, i) => { if (!c.bot) { c.duelId = m.id; send(c, { type: 'duel_start', id: m.id, you: i, players: m.p.map(x => ({ name: x.name })), pot: m.pot, net: m.net, stake, practice, currency: m.cur }); } });
    setTimeout(() => nextRound(m), 1200);
  }

  function target(m) { return m.kind === 'hilo' ? 3 : 2; }
  function nextRound(m) {
    if (m.done) return; m.round++; m.moves = [null, null];
    if (m.kind === 'dice' || m.kind === 'spin' || m.kind === 'coin') return resolve(m);
    m.state = m.kind === 'hilo' ? { card: rnd(2, 12) } : m.kind === 'number' ? { secret: rnd(1, 100) } : {};
    m.deadline = Date.now() + MOVE_MS;
    m.p.forEach((c, i) => { if (c.bot) { m.moves[i] = randomMove(m); } else send(c, Object.assign({ type: 'duel_need_move', id: m.id, kind: m.kind, round: m.round, score: m.score, deadline: m.deadline }, m.kind === 'hilo' ? { card: m.state.card } : {})); });
    clearTimeout(m.timer); m.timer = setTimeout(() => { for (let i = 0; i < 2; i++) if (m.moves[i] === null) m.moves[i] = randomMove(m); resolve(m); }, MOVE_MS + 500);
    if (m.moves[0] !== null && m.moves[1] !== null) { clearTimeout(m.timer); setTimeout(() => resolve(m), 600); }
  }
  function randomMove(m) { return m.kind === 'rps' ? 'rps'[rnd(0, 2)] : m.kind === 'hilo' ? (rnd(0, 1) ? 'hi' : 'lo') : rnd(1, 100); }
  function validMove(m, mv) { return m.kind === 'rps' ? /^[rps]$/.test(mv) : m.kind === 'hilo' ? (mv === 'hi' || mv === 'lo') : (Number.isInteger(mv) && mv >= 1 && mv <= 100); }

  function resolve(m) {
    if (m.done || m.resolving) return; m.resolving = true; clearTimeout(m.timer);
    let view, winner = -1;
    if (m.kind === 'dice') {
      const rolls = [[rnd(1, 6), rnd(1, 6)], [rnd(1, 6), rnd(1, 6)]], totals = rolls.map(r => r[0] + r[1]);
      view = { kind: 'dice', rolls, totals }; winner = totals[0] === totals[1] ? -1 : totals[0] > totals[1] ? 0 : 1;
    } else if (m.kind === 'spin') {
      const values = [rnd(1, 100), rnd(1, 100)]; view = { kind: 'spin', values }; winner = values[0] === values[1] ? -1 : values[0] > values[1] ? 0 : 1;
    } else if (m.kind === 'coin') {
      const side = rnd(0, 1) ? 'H' : 'T'; view = { kind: 'coin', side }; winner = side === 'H' ? 0 : 1;
    } else if (m.kind === 'rps') {
      const mv = m.moves, beats = { r: 's', p: 'r', s: 'p' }; view = { kind: 'rps', moves: mv.slice() };
      winner = mv[0] === mv[1] ? -1 : beats[mv[0]] === mv[1] ? 0 : 1;
    } else if (m.kind === 'number') {
      const s = m.state.secret, g = m.moves, d0 = Math.abs(g[0] - s), d1 = Math.abs(g[1] - s); view = { kind: 'number', secret: s, guesses: g.slice() };
      winner = d0 === d1 ? -1 : d0 < d1 ? 0 : 1;
    } else {
      const card = m.state.card; let next = rnd(1, 13); while (next === card) next = rnd(1, 13);
      const right = m.moves.map(g => g === 'hi' ? next > card : next < card); view = { kind: 'hilo', card, next, guesses: m.moves.slice(), right };
      winner = right[0] === right[1] ? -1 : right[0] ? 0 : 1;
    }
    if (winner >= 0) m.score[winner]++;
    m.p.forEach(c => { if (!c.bot) send(c, { type: 'duel_round', id: m.id, view, winner, score: m.score }); });
    const lead = m.score[0] === m.score[1] ? -1 : m.score[0] > m.score[1] ? 0 : 1;
    const over = m.kind === 'hilo' ? (m.score[0] >= 3 || m.score[1] >= 3 || (m.round >= 5 && lead >= 0)) : (m.score[0] >= 2 || m.score[1] >= 2);
    setTimeout(() => { m.resolving = false; over ? finish(m, lead, false) : nextRound(m); }, PAUSE_MS);
  }

  function finish(m, winner, aborted, refunded) {
    if (m.done) return; m.done = true; clearTimeout(m.timer); matches.delete(m.id);
    const refund = !!refunded;
    m.p.forEach((c, i) => {
      if (c.bot) return; c.duelId = null;
      const pay = refund ? m.stake : (winner === i ? m.net : 0);
      if (!m.practice && wallet && pay > 0) credit(c, m.cur, pay, refund ? 'duel_refund' : 'duel_payout', m.id);
      send(c, { type: 'duel_end', id: m.id, you: i, winner, payout: m.practice ? 0 : pay, refunded: refund, aborted: !!aborted, practice: m.practice, score: m.score, currency: m.cur });
    });
  }

  return {
    onMessage(c, msg) {
      const t = msg.type;
      if (t === 'duel_queue') {
        const game = String(msg.game || ''), stake = +msg.stake, cur = msg.currency === 'xlm' ? 'xlm' : 'paper';
        if (!KIND[game]) return err(c, 'Unknown game.');
        if (!STAKES.includes(stake)) return err(c, 'Pick an entry of ' + STAKES.join(', ') + '.');
        if (c.duelId || [...queue.values()].includes(c)) return err(c, 'You already have a duel open.');
        const why = chargeable(c, stake, cur); if (why) return err(c, why);
        const key = game + ':' + stake + ':' + cur, other = queue.get(key);
        if (other && other !== c && other.ws && other.ws.readyState === 1 && !(other.uid && other.uid === c.uid)) { queue.delete(key); return start(game, stake, other, c, false, cur); }
        queue.set(key, c); return send(c, { type: 'duel_waiting' });
      }
      if (t === 'duel_cancel') { dequeue(c); return send(c, { type: 'duel_cancelled' }); }
      if (t === 'duel_bot') {
        const game = String(msg.game || ''); if (!KIND[game] || c.duelId) return; dequeue(c);
        return start(game, 0, c, { bot: true, name: BOTS[rnd(0, BOTS.length - 1)] }, true);
      }
      if (t === 'duel_move') {
        const m = matches.get(String(msg.id)); if (!m || m.done) return; const i = m.p.indexOf(c); if (i < 0 || m.moves[i] !== null || !m.deadline) return;
        let mv = msg.move; if (m.kind === 'number') mv = +mv; if (!validMove(m, mv)) return;
        m.moves[i] = mv; if (m.moves[0] !== null && m.moves[1] !== null) { clearTimeout(m.timer); m.timer = setTimeout(() => resolve(m), 400); }
      }
    },
    onClose(c) {
      dequeue(c);
      const m = c.duelId && matches.get(c.duelId); if (!m || m.done) return;
      const i = m.p.indexOf(c), o = m.p[1 - i];
      if (m.practice || o.bot) return finish(m, -1, true, !m.practice);   // nobody to pay: refund the entry
      finish(m, 1 - i, false, false);                                       // leaving mid-duel forfeits the pot
    },
  };
}
module.exports = { createDuels };
