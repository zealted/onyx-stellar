/* Head-to-head duels (Dice Duel, Coin Flip, HiLo Streak). The server runs the rules and the dice/coin/cards,
 * this file only shows what the server says. Needs theme.css, wallet.js, onyx-mp.js. Paper money, every country. */
(function (w, d) {
  'use strict';
  if (w.OcDuel || !w.OnyxMP || !w.OcWallet) return;
  var GAME = (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
  var KIND = { 'dice-duel': 'dice', 'coin-flip': 'coin', 'hilo-streak': 'hilo', 'rock-paper-scissors': 'rps', 'number-guess': 'number', 'spin-battle': 'spin' }[GAME];
  if (!KIND) return;
  var MP = w.OnyxMP, WAL = w.OcWallet, stake = 5, st = null, ui = {}, busy = false, waitTimer = null, moveTimer = null;
  var FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'], CARD = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function money(x) { return Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function el(t, c, h) { var n = d.createElement(t); if (c) n.className = c; if (h !== undefined) n.innerHTML = h; return n; }

  var css = d.createElement('style');
  css.textContent = [
    '.ocd-pill{position:fixed;left:12px;bottom:54px;z-index:8500;padding:8px 13px;border-radius:999px;border:1px solid var(--oc-violet);background:var(--oc-bg-2);color:var(--oc-text);font:800 11px/1 Inter,system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;box-shadow:0 4px 18px rgb(var(--oc-shade-rgb)/calc(.35 * var(--oc-shade-k)))}',
    '.ocd-back{position:fixed;inset:0;z-index:2147482500;display:none;align-items:center;justify-content:center;background:rgb(0 0 0/.72);backdrop-filter:blur(6px)}.ocd-back.on{display:flex}',
    '.ocd-card{width:min(94vw,400px);max-height:92vh;overflow:auto;background:var(--oc-bg-2);color:var(--oc-text);border:1px solid var(--oc-line-2);border-radius:20px;padding:18px;font-family:Inter,system-ui,sans-serif;text-align:center}',
    '.ocd-card h3{margin:0 0 4px;font-size:18px;font-weight:900}.ocd-card p{margin:0 0 12px;font-size:12.5px;line-height:1.5;color:var(--oc-dim)}',
    '.ocd-row{display:flex;gap:7px;justify-content:center;margin:8px 0}.ocd-chip{flex:1;padding:10px 0;border-radius:11px;border:1px solid var(--oc-line-2);background:var(--oc-bg-3);color:var(--oc-text);font:800 14px Inter,system-ui,sans-serif;cursor:pointer}',
    '.ocd-chip.on{border-color:var(--oc-violet);background:rgb(var(--oc-violet-rgb)/.16);color:var(--oc-violet)}.ocd-chip:disabled{opacity:.35;cursor:not-allowed}',
    '.ocd-go{width:100%;margin-top:10px;padding:13px;border:0;border-radius:12px;background:var(--oc-accent);color:var(--oc-on-accent);font:900 14px Inter,system-ui,sans-serif;letter-spacing:.05em;cursor:pointer}.ocd-go.alt{background:var(--oc-bg-3);color:var(--oc-text);border:1px solid var(--oc-line-2)}.ocd-go:disabled{opacity:.4}',
    '.ocd-vs{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0 10px}.ocd-p{flex:1;padding:8px;border-radius:12px;background:var(--oc-bg-3);border:1px solid var(--oc-line)}.ocd-p.me{border-color:var(--oc-accent)}',
    '.ocd-p b{display:block;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ocd-p span{font-size:26px;font-weight:900;font-variant-numeric:tabular-nums}',
    '.ocd-stage{min-height:120px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;font-size:15px;font-weight:700}',
    '.ocd-big{font-size:46px;line-height:1;letter-spacing:6px}.ocd-win{color:var(--oc-up)}.ocd-lose{color:var(--oc-down)}.ocd-dim{color:var(--oc-dim);font-size:12px;font-weight:600}',
    '@keyframes ocdpop{0%{transform:scale(.3) rotate(-30deg);opacity:0}70%{transform:scale(1.15) rotate(6deg)}100%{transform:scale(1) rotate(0);opacity:1}}.ocd-anim{animation:ocdpop .45s ease-out}'
  ].join('\n');
  (d.head || d.documentElement).appendChild(css);

  function build() {
    ui.pill = el('button', 'ocd-pill', '⚔ HEAD-TO-HEAD'); ui.pill.type = 'button'; ui.pill.onclick = open;
    ui.back = el('div', 'ocd-back'); ui.card = el('div', 'ocd-card'); ui.back.appendChild(ui.card);
    d.body.append(ui.pill, ui.back);
  }
  function open() { if (st) { ui.back.classList.add('on'); return; } menu(); ui.back.classList.add('on'); }
  function close() { ui.back.classList.remove('on'); }
  function stakeOk(v) { return v <= WAL.balance(); }

  function menu(note) {
    var c = ui.card, rules = { dice: 'Each round you both roll 2 dice. Higher total wins the round. First to 2 rounds wins.', coin: 'You are Heads, your opponent is Tails. The server flips. First to 2 flips wins.', hilo: 'Both guess if the next card is higher or lower. Best of 5 rounds; ties go to sudden death.', rps: 'Both pick rock, paper or scissors in secret. The server reveals. First to 2 rounds wins, ties replay.', number: 'The server picks a secret number from 1 to 100. Both guess in secret, the closest guess wins the round. First to 2 rounds.', spin: 'Each round the server spins the wheel for both of you, 1 to 100. Higher wins. First to 2 rounds.' }[KIND];
    c.replaceChildren(el('h3', '', '⚔ Head-to-head'), el('p', '', rules + ' The server rolls, flips and deals, so nobody can fake a result. Winner takes the pot minus 5%. Paper money, open to every country.'));
    c.appendChild(el('p', '', 'Entry · wallet ' + money(WAL.balance())));
    var row = el('div', 'ocd-row'); [1, 5, 10, 25].forEach(function (v) { var b = el('button', 'ocd-chip' + (v === stake ? ' on' : ''), v); b.type = 'button'; b.disabled = !stakeOk(v); b.onclick = function () { stake = v; menu(); }; row.appendChild(b); }); c.appendChild(row);
    var go = el('button', 'ocd-go', MP.configured() ? 'FIND AN OPPONENT' : 'HEAD-TO-HEAD COMING ONLINE'); go.type = 'button'; go.disabled = !MP.configured() || !stakeOk(stake) || busy; go.onclick = find; c.appendChild(go);
    c.appendChild(el('p', 'ocd-dim', note || (MP.configured() ? '' : 'The games server is not connected yet.')));
    var x = el('button', 'ocd-go alt', 'CLOSE'); x.type = 'button'; x.onclick = close; c.appendChild(x);
  }

  async function find() {
    busy = true; var c = ui.card; c.replaceChildren(el('h3', '', 'Looking for an opponent…'), el('p', '', 'Entry ' + money(stake) + '. You will be matched with the next player who picks the same entry.'));
    var cancel = el('button', 'ocd-go alt', 'CANCEL'); cancel.type = 'button'; cancel.onclick = function () { MP.duelSend({ type: 'duel_cancel' }); busy = false; clearTimeout(waitTimer); menu(); }; c.appendChild(cancel);
    try {
      await MP.connect();
      if (MP.wallet().enabled) {
        var vs = await MP.syncWallet(WAL.balance());
        if (!vs) { busy = false; return menu('Sign in to play paid duels.'); }
        if (vs.balance < stake) { busy = false; return menu('Your verified balance is ' + money(vs.balance) + ', below this entry. Winnings you have not synced yet unlock gradually each hour.'); }
      }
      MP.duelSend({ type: 'duel_queue', game: GAME, stake: stake });
      waitTimer = setTimeout(function () {
        var p = ui.card.querySelector('p'); if (!p || st) return;
        p.textContent = 'Still waiting. It is quiet right now. Keep waiting, or play a free practice match against a bot (nothing staked, nothing won).';
        var pr = el('button', 'ocd-go', 'PRACTICE VS BOT (FREE)'); pr.type = 'button';
        pr.onclick = function () { clearTimeout(waitTimer); MP.duelSend({ type: 'duel_cancel' }); MP.duelSend({ type: 'duel_bot', game: GAME }); };
        ui.card.insertBefore(pr, ui.card.lastChild);
      }, 20000);
    } catch (e) { busy = false; menu('Could not reach the games server.'); }
  }

  function arena() {
    var c = ui.card, me = st.you, opp = 1 - me;
    c.replaceChildren();
    c.appendChild(el('h3', '', '⚔ ' + esc(st.players[me].name) + ' vs ' + esc(st.players[opp].name)));
    c.appendChild(el('p', '', st.practice ? 'Free practice match · nothing staked, nothing won' : 'Pot ' + money(st.pot) + ' · winner gets ' + money(st.net)));
    var vs = el('div', 'ocd-vs'); vs.id = 'ocdScore';
    vs.innerHTML = '<div class="ocd-p me"><b>You</b><span>' + st.score[me] + '</span></div><div class="ocd-dim">VS</div><div class="ocd-p"><b>' + esc(st.players[opp].name) + '</b><span>' + st.score[opp] + '</span></div>';
    c.appendChild(vs); ui.stage = el('div', 'ocd-stage', '<div class="ocd-dim">Get ready…</div>'); c.appendChild(ui.stage);
  }
  function setScore(sc) { st.score = sc; var v = d.getElementById('ocdScore'); if (v) v.innerHTML = '<div class="ocd-p me"><b>You</b><span>' + sc[st.you] + '</span></div><div class="ocd-dim">VS</div><div class="ocd-p"><b>' + esc(st.players[1 - st.you].name) + '</b><span>' + sc[1 - st.you] + '</span></div>'; }

  function onMsg(m) {
    if (m.type === 'duel_waiting') return;
    if (m.type === 'duel_error') { busy = false; st = null; WAL.thaw(); clearTimeout(waitTimer); ui.back.classList.add('on'); return menu(m.message || 'Could not start the duel.'); }
    if (m.type === 'duel_cancelled') return;
    if (m.type === 'duel_start') {
      clearTimeout(waitTimer); if (!m.practice) { WAL.adjust(-m.stake); WAL.freeze(); }   // the entry fee is taken; the game page may not change the balance until the duel ends
      st = { practice: !!m.practice, id: m.id, you: m.you, players: m.players, pot: m.pot, net: m.net, stake: m.stake, score: [0, 0] }; ui.back.classList.add('on'); arena(); return;
    }
    if (!st || m.id !== st.id) return;
    if (m.type === 'duel_round') return round(m);
    if (m.type === 'duel_need_move') return needMove(m);
    if (m.type === 'duel_end') return end(m);
  }
  function round(m) {
    clearInterval(moveTimer); var v = m.view, me = st.you, opp = 1 - me, html = '';
    if (v.kind === 'dice') {
      var f = function (r) { return FACE[r[0]] + ' ' + FACE[r[1]]; };
      html = '<div class="ocd-big ocd-anim">' + f(v.rolls[me]) + '</div><div>You rolled <b>' + v.totals[me] + '</b></div><div class="ocd-dim">' + esc(st.players[opp].name) + ': ' + f(v.rolls[opp]) + ' = ' + v.totals[opp] + '</div>';
    } else if (v.kind === 'spin') {
      html = '<div class="ocd-big ocd-anim">🎡 ' + v.values[me] + '</div><div class="ocd-dim">' + esc(st.players[opp].name) + ': ' + v.values[opp] + '</div>';
    } else if (v.kind === 'rps') {
      var E = { r: '✊', p: '✋', s: '✌️' };
      html = '<div class="ocd-big ocd-anim">' + E[v.moves[me]] + ' vs ' + E[v.moves[opp]] + '</div><div class="ocd-dim">You vs ' + esc(st.players[opp].name) + '</div>';
    } else if (v.kind === 'number') {
      html = '<div class="ocd-dim">The secret number was</div><div class="ocd-big ocd-anim">' + v.secret + '</div><div>You guessed <b>' + v.guesses[me] + '</b></div><div class="ocd-dim">' + esc(st.players[opp].name) + ' guessed ' + v.guesses[opp] + '</div>';
    } else if (v.kind === 'coin') {
      html = '<div class="ocd-big ocd-anim">🪙</div><div><b>' + (v.side === 'H' ? 'HEADS' : 'TAILS') + '</b></div><div class="ocd-dim">' + (me === 0 ? 'You are Heads' : 'You are Tails') + '</div>';
    } else {
      html = '<div class="ocd-big ocd-anim">' + CARD[v.card] + ' → ' + CARD[v.next] + '</div><div>You guessed <b>' + (v.guesses[me] === 'hi' ? 'higher' : 'lower') + '</b> ' + (v.right[me] ? '✓' : '✗') + '</div><div class="ocd-dim">' + esc(st.players[opp].name) + ': ' + (v.guesses[opp] === 'hi' ? 'higher' : 'lower') + ' ' + (v.right[opp] ? '✓' : '✗') + '</div>';
    }
    var line = m.winner < 0 ? (KIND === 'hilo' ? '' : 'Tie, roll again') : (m.winner === me ? '<span class="ocd-win">You take the round</span>' : '<span class="ocd-lose">' + esc(st.players[opp].name) + ' takes the round</span>');
    ui.stage.innerHTML = html + (line ? '<div>' + line + '</div>' : ''); setScore(m.score);
  }
  function needMove2(m) {
    setScore(m.score); var left = Math.max(1, Math.round((m.deadline - Date.now()) / 1000));
    function lock(g) { MP.duelSend({ type: 'duel_move', id: st.id, move: g }); ui.stage.querySelectorAll('button,input').forEach(function (b) { b.disabled = true; }); var t = d.getElementById('ocdT'); if (t) t.textContent = 'Locked in, waiting for ' + st.players[1 - st.you].name + '…'; clearInterval(moveTimer); }
    if (m.kind === 'rps') {
      ui.stage.innerHTML = '<div class="ocd-dim">Round ' + m.round + ' · pick one</div><div class="ocd-row" style="width:100%"><button class="ocd-chip" data-ocg="r" style="font-size:30px">✊</button><button class="ocd-chip" data-ocg="p" style="font-size:30px">✋</button><button class="ocd-chip" data-ocg="s" style="font-size:30px">✌️</button></div><div class="ocd-dim" id="ocdT">' + left + 's</div>';
      ui.stage.querySelectorAll('[data-ocg]').forEach(function (b) { b.onclick = function () { lock(b.getAttribute("data-ocg")); }; });
    } else {
      ui.stage.innerHTML = '<div class="ocd-dim">Round ' + m.round + ' · guess the secret number 1-100</div><div class="ocd-row" style="width:100%"><input id="ocdN" type="number" min="1" max="100" inputmode="numeric" placeholder="1-100" style="flex:1;padding:12px;border-radius:11px;border:1px solid var(--oc-line-2);background:var(--oc-bg-3);color:var(--oc-text);font:800 16px Inter,system-ui,sans-serif;text-align:center"><button class="ocd-chip" id="ocdOk" style="flex:0 0 90px">LOCK IN</button></div><div class="ocd-dim" id="ocdT">' + left + 's</div>';
      d.getElementById('ocdOk').onclick = function () { var n = parseInt(d.getElementById('ocdN').value, 10); if (n >= 1 && n <= 100) lock(n); };
    }
    clearInterval(moveTimer); moveTimer = setInterval(function () { var t = d.getElementById('ocdT'), s = Math.round((m.deadline - Date.now()) / 1000); if (t && !/Locked/.test(t.textContent)) t.textContent = Math.max(0, s) + 's'; }, 500);
  }
  function needMove(m) {
    if (m.kind === 'rps' || m.kind === 'number') return needMove2(m);
    setScore(m.score); var left = Math.max(1, Math.round((m.deadline - Date.now()) / 1000));
    ui.stage.innerHTML = '<div class="ocd-dim">Round ' + m.round + ' · the card is</div><div class="ocd-big ocd-anim">' + CARD[m.card] + '</div><div class="ocd-row" style="width:100%"><button class="ocd-chip" id="ocdLo">▼ LOWER</button><button class="ocd-chip" id="ocdHi">▲ HIGHER</button></div><div class="ocd-dim" id="ocdT">' + left + 's</div>';
    function pick(g) { MP.duelSend({ type: 'duel_move', id: st.id, move: g }); ui.stage.querySelectorAll('button').forEach(function (b) { b.disabled = true; }); ui.stage.querySelector('#ocdT').textContent = 'Locked in, waiting for ' + esc(st.players[1 - st.you].name) + '…'; clearInterval(moveTimer); }
    d.getElementById('ocdLo').onclick = function () { pick('lo'); }; d.getElementById('ocdHi').onclick = function () { pick('hi'); };
    clearInterval(moveTimer); moveTimer = setInterval(function () { var t = d.getElementById('ocdT'), s = Math.round((m.deadline - Date.now()) / 1000); if (t && !/Locked/.test(t.textContent)) t.textContent = Math.max(0, s) + 's'; }, 500);
  }
  function end(m) {
    clearInterval(moveTimer);
    if (m.payout && !m.practice) WAL.adjust(m.payout);
    var title = m.refunded ? (m.aborted ? 'Duel cancelled · refunded' : 'Draw · entry refunded') : (m.winner === m.you ? '🏆 You win!' : esc(st.players[1 - st.you].name) + ' wins');
    var sub = m.practice ? 'Practice only: your wallet did not change.' : m.refunded ? 'Your entry went back to your wallet.' : (m.winner === m.you ? '+' + money(m.payout) + ' paper money added to your wallet.' : 'Entry lost: ' + money(st.stake) + '.');
    setScore(m.score); ui.stage.innerHTML = '<div class="ocd-big">' + (m.refunded ? '🤝' : m.winner === m.you ? '🏆' : '💤') + '</div><div><b>' + title + '</b></div><div class="ocd-dim">' + sub + '</div>';
    var again = el('button', 'ocd-go', 'BACK TO THE GAME'); again.type = 'button';
    again.onclick = function () { var pr = st && st.practice; st = null; busy = false; if (pr) { ui.back.classList.remove('on'); menu(); } else location.reload(); };   // reload so the game shows the updated balance
    ui.card.appendChild(again);
  }

  MP.duelOn(onMsg);
  w.OcDuel = { game: GAME };
  function start() { build(); MP.connect().catch(function () {}); }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})(window, document);
