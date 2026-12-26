/* OnyxCapital Live Tables — play any game against real people for paper money.
 * Everyone at a table pays the same entry fee from the shared wallet (the portfolio balance), plays the game
 * normally for a fixed time, and the biggest paper-money PROFIT over that time wins the pot (minus 5%).
 * Needs: theme.css, wallet.js, mp-config.js, onyx-mp.js. Paper money only; open to every country. */
(function (w, d) {
  'use strict';
  if (w.OcTable || !w.OnyxMP || !w.OcWallet) return;
  var GAME = (location.pathname.split('/').pop() || 'game').replace(/\.html$/, '').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  var TITLE = (d.title || GAME).replace(/\s*[|·–—-]\s*.*$/, '').trim() || GAME;
  var SKEY = 'oc_table', CKEY = 'oc_credited';
  var MP = w.OnyxMP, WAL = w.OcWallet;
  var lastWSync = 0, sess = null, tick = null, board = {}, lastSent = 0, lastProfit = null, finishing = false, picks = { stake: 10, size: 6, mins: 3 };
  var ui = {};

  try { sess = JSON.parse(sessionStorage.getItem(SKEY) || 'null'); } catch (e) { sess = null; }
  function save() { try { sessionStorage.setItem(SKEY, JSON.stringify(sess)); } catch (e) {} }
  function clear() { sess = null; try { sessionStorage.removeItem(SKEY); } catch (e) {} }
  function credited() { try { return JSON.parse(localStorage.getItem(CKEY) || '[]'); } catch (e) { return []; } }
  function markCredited(id) { var c = credited(); if (c.indexOf(id) < 0) c.push(id); try { localStorage.setItem(CKEY, JSON.stringify(c.slice(-60))); } catch (e) {} }
  function money(x) { return (x < 0 ? '-' : '') + Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function el(tag, cls, html) { var n = d.createElement(tag); if (cls) n.className = cls; if (html !== undefined) n.innerHTML = html; return n; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var css = d.createElement('style');
  css.textContent = [
    '.oclt-pill{position:fixed;left:12px;bottom:12px;z-index:8500;display:flex;align-items:center;gap:7px;padding:8px 13px;border-radius:999px;border:1px solid var(--oc-accent);background:var(--oc-bg-2);color:var(--oc-text);font:800 11px/1 Inter,system-ui,sans-serif;letter-spacing:.06em;cursor:pointer;box-shadow:0 4px 18px rgb(var(--oc-shade-rgb)/calc(.35 * var(--oc-shade-k)))}',
    '.oclt-pill i{width:8px;height:8px;border-radius:50%;background:var(--oc-up);box-shadow:0 0 8px var(--oc-up)}',
    '.oclt-back{position:fixed;inset:0;z-index:2147482000;display:none;align-items:flex-end;justify-content:center;background:rgb(0 0 0/.6);backdrop-filter:blur(6px)}',
    '.oclt-back.on{display:flex}',
    '.oclt-card{width:100%;max-width:440px;max-height:92vh;overflow:auto;background:var(--oc-bg-2);color:var(--oc-text);border:1px solid var(--oc-line-2);border-radius:20px 20px 0 0;padding:18px 18px 22px;font-family:Inter,system-ui,sans-serif}',
    '@media(min-width:600px){.oclt-back{align-items:center}.oclt-card{border-radius:20px}}',
    '.oclt-card h3{margin:0 0 4px;font-size:18px;font-weight:900}.oclt-card p{margin:0 0 12px;font-size:12.5px;line-height:1.5;color:var(--oc-dim)}',
    '.oclt-lbl{font-size:10px;font-weight:800;letter-spacing:.12em;color:var(--oc-accent);margin:12px 0 6px}',
    '.oclt-row{display:flex;gap:7px;flex-wrap:wrap}',
    '.oclt-chip{flex:1;min-width:62px;padding:10px 0;border-radius:11px;border:1px solid var(--oc-line-2);background:var(--oc-bg-3);color:var(--oc-text);font:800 14px Inter,system-ui,sans-serif;cursor:pointer}',
    '.oclt-chip.on{border-color:var(--oc-violet);background:rgb(var(--oc-violet-rgb)/.16);color:var(--oc-violet)}',
    '.oclt-chip:disabled{opacity:.35;cursor:not-allowed}',
    '.oclt-go{width:100%;margin-top:16px;padding:14px;border:0;border-radius:13px;background:var(--oc-accent);color:var(--oc-on-accent);font:900 14px Inter,system-ui,sans-serif;letter-spacing:.06em;cursor:pointer}',
    '.oclt-go.alt{background:var(--oc-bg-3);color:var(--oc-text);border:1px solid var(--oc-line-2)}.oclt-go:disabled{opacity:.4;cursor:not-allowed}',
    '.oclt-note{margin-top:10px;font-size:11.5px;color:var(--oc-dim);min-height:16px}',
    '.oclt-hud{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:8800;width:min(94vw,360px);background:var(--oc-bg-2);color:var(--oc-text);border:1px solid var(--oc-accent);border-radius:14px;font:700 12px Inter,system-ui,sans-serif;box-shadow:0 6px 22px rgb(var(--oc-shade-rgb)/calc(.4 * var(--oc-shade-k)))}',
    '.oclt-hud .top{display:flex;align-items:center;gap:10px;padding:8px 12px;cursor:pointer}.oclt-hud .t{font-size:15px;font-weight:900;font-variant-numeric:tabular-nums}',
    '.oclt-hud .sp{flex:1}.oclt-up{color:var(--oc-up)}.oclt-down{color:var(--oc-down)}',
    '.oclt-hud .lb{display:none;border-top:1px solid var(--oc-line);padding:6px 12px 10px}.oclt-hud.open .lb{display:block}',
    '.oclt-hud .lb div{display:flex;justify-content:space-between;padding:3px 0;font-weight:600}.oclt-hud .lb .me{color:var(--oc-accent);font-weight:800}',
    '.oclt-over{position:fixed;inset:0;z-index:2147481000;display:none;align-items:center;justify-content:center;background:rgb(0 0 0/.72);backdrop-filter:blur(4px)}.oclt-over.on{display:flex}',
    '.oclt-over .box{width:min(92vw,380px);background:var(--oc-bg-2);color:var(--oc-text);border:1px solid var(--oc-line-2);border-radius:18px;padding:20px;text-align:center;font-family:Inter,system-ui,sans-serif}',
    '.oclt-over h2{margin:0 0 6px;font-size:22px;font-weight:900}.oclt-over .sub{font-size:12.5px;color:var(--oc-dim);margin-bottom:12px;line-height:1.5}',
    '.oclt-over .rk{text-align:left;margin:8px 0 4px}.oclt-over .rk div{display:flex;justify-content:space-between;padding:5px 2px;border-bottom:1px solid var(--oc-line);font-size:13px}'
  ].join('\n');
  (d.head || d.documentElement).appendChild(css);

  // ---------- pill + panel ----------
  function build() {
    ui.pill = el('button', 'oclt-pill', '<i></i><span>LIVE TABLES</span>');
    ui.pill.type = 'button'; ui.pill.onclick = openPanel;
    ui.back = el('div', 'oclt-back'); ui.card = el('div', 'oclt-card'); ui.back.appendChild(ui.card);
    ui.back.addEventListener('click', function (e) { if (e.target === ui.back && !ui.searching) ui.back.classList.remove('on'); });
    ui.hud = el('div', 'oclt-hud'); ui.hud.style.display = 'none';
    ui.over = el('div', 'oclt-over'); ui.overBox = el('div', 'box'); ui.over.appendChild(ui.overBox);
    d.body.append(ui.pill, ui.back, ui.hud, ui.over);
    if (MP.configured()) MP.presence(function (p) {
      var n = p.online || 0, here = (p.queued && p.queued[GAME]) || 0;
      ui.pill.lastChild.textContent = 'LIVE TABLES · ' + n + ' online' + (here ? ' · ' + here + ' waiting' : '');
    });
  }
  function chips(name, vals, fmt, disabledFn) {
    var row = el('div', 'oclt-row');
    vals.forEach(function (v) {
      var b = el('button', 'oclt-chip' + (picks[name] === v ? ' on' : ''), fmt(v)); b.type = 'button';
      if (disabledFn && disabledFn(v)) b.disabled = true;
      b.onclick = function () { picks[name] = v; render(); }; row.appendChild(b);
    });
    return row;
  }
  function render() {
    var c = ui.card, bal = WAL.balance(), configured = MP.configured();
    c.replaceChildren();
    c.appendChild(el('h3', '', '🏆 Live table · ' + esc(TITLE)));
    c.appendChild(el('p', '', 'Play this game against real people. Everyone pays the same entry from their wallet and plays for the time limit. The biggest paper-money profit wins the whole pot (minus 5%). Open to every country, paper money only.'));
    if (picks.stake > bal) picks.stake = [100, 25, 10, 5, 1].filter(function (v) { return v <= bal; })[0] || 1;
    c.appendChild(el('div', 'oclt-lbl', 'ENTRY · wallet ' + money(bal)));
    c.appendChild(chips('stake', [1, 5, 10, 25, 100], function (v) { return v; }, function (v) { return v > bal; }));
    c.appendChild(el('div', 'oclt-lbl', 'PLAYERS AT THE TABLE'));
    c.appendChild(chips('size', [2, 4, 6, 8], function (v) { return v; }));
    c.appendChild(el('div', 'oclt-lbl', 'TIME LIMIT'));
    c.appendChild(chips('mins', [3, 5, 10], function (v) { return v + ' min'; }));
    var win = picks.stake * picks.size * 0.95;
    c.appendChild(el('p', '', '<br>Full table pays <b>' + money(win) + '</b> to the winner. If fewer people show up the table starts smaller; if nobody joins, nothing is taken.'));
    var go = el('button', 'oclt-go', configured ? 'JOIN TABLE' : 'LIVE TABLES COMING ONLINE'); go.type = 'button'; go.disabled = !configured || bal < picks.stake;
    go.onclick = join; c.appendChild(go);
    ui.note = el('div', 'oclt-note', configured ? (bal < picks.stake ? 'Not enough balance for this entry.' : '') : 'The games server is not connected yet, so tables cannot start.');
    c.appendChild(ui.note);
    var x = el('button', 'oclt-go alt', 'CLOSE'); x.type = 'button'; x.onclick = function () { ui.back.classList.remove('on'); }; c.appendChild(x);
  }
  function openPanel() { if (sess && !sess.over) { ui.hud.classList.add('open'); return; } ui.searching = false; render(); ui.back.classList.add('on'); }

  async function join() {
    var stake = picks.stake; ui.searching = true;
    ui.card.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    var cancel = el('button', 'oclt-go alt', 'CANCEL'); cancel.type = 'button';
    cancel.onclick = function () { MP.cancel(); ui.searching = false; render(); };
    ui.card.appendChild(cancel); ui.note.textContent = 'Looking for players…';
    try {
      await MP.connect();
      if (MP.wallet().enabled) {
        var vs = await MP.syncWallet(WAL.balance());
        if (!vs) { ui.searching = false; render(); ui.note.textContent = 'Sign in to join paid tables.'; return; }
        if (vs.balance < stake) { ui.searching = false; render(); ui.note.textContent = 'Your verified balance is ' + money(vs.balance) + ', below this entry. Winnings you have not synced yet unlock gradually each hour.'; return; }
      }
      var mt = await MP.find({ game: GAME, stake: stake, size: picks.size, duration: picks.mins * 60, scoreCap: 1000000,
        onQueue: function (have, size, fill) { ui.note.textContent = 'Players found: ' + have + '/' + size + (fill ? ' · starting in ' + Math.ceil(fill / 1000) + 's if no more join' : ''); } });
      ui.searching = false;
      if (mt.solo) { ui.note.textContent = 'Nobody else joined this time. Nothing was charged. Try again in a moment.'; setTimeout(render, 2500); return; }
      if (WAL.balance() < stake) { ui.note.textContent = 'Balance dropped below the entry. Table skipped.'; return; }
      WAL.adjust(-stake);
      sess = { matchId: mt.id, stake: stake, net: mt.net, pot: mt.pot, startsAt: mt.startsAt, endsAt: mt.endsAt, baseline: WAL.balance(), me: MP.me().id, players: mt.players, name: TITLE };
      save();
      ui.card.replaceChildren(el('h3', '', 'Table found!'), el('p', '', mt.players.map(function (p) { return esc(p.name); }).join(' · ') + '<br>Pot ' + money(mt.pot) + ' · starting now'));
      setTimeout(function () { location.reload(); }, 1200);
    } catch (e) { ui.searching = false; render(); var em = String(e && e.message || e); ui.note.textContent = /server|disconnected|timeout|unreachable|configured/i.test(em) ? 'Could not reach the games server: ' + em + '.' : em; }
  }

  // ---------- running table ----------
  function profit() { return Math.round((WAL.balance() - sess.baseline) * 100) / 100; }
  function nameOf(id) { var p = sess.players.find(function (x) { return x.id === id; }); return p ? (id === sess.me ? 'You' : p.name) : 'Player'; }
  function drawHud() {
    var now = Date.now(), pre = now < sess.startsAt, left = Math.max(0, sess.endsAt - now), pf = profit();
    var scores = Object.assign({}, board); scores[sess.me] = pf;
    var order = Object.keys(scores).sort(function (a, b) { return scores[b] - scores[a]; });
    var rank = order.indexOf(sess.me) + 1, mm = Math.floor(left / 60000), ss = Math.floor(left / 1000) % 60;
    ui.hud.innerHTML = '<div class="top"><span>' + esc(sess.name) + '</span><span class="sp"></span><span>' + (pre ? 'STARTS IN ' + Math.ceil((sess.startsAt - now) / 1000) : '#' + rank + '/' + sess.players.length) + '</span>' +
      '<span class="' + (pf >= 0 ? 'oclt-up' : 'oclt-down') + '">' + (pf >= 0 ? '+' : '') + money(pf) + '</span><span class="t">' + mm + ':' + String(ss).padStart(2, '0') + '</span></div>' +
      '<div class="lb">' + order.map(function (id) { return '<div class="' + (id === sess.me ? 'me' : '') + '"><span>' + esc(nameOf(id)) + '</span><span>' + (scores[id] >= 0 ? '+' : '') + money(scores[id]) + '</span></div>'; }).join('') +
      '<div style="color:var(--oc-dim);font-size:11px;padding-top:6px">Profit = wallet now minus wallet at the start. Finish your round before time runs out; open bets count as lost.</div></div>';
    ui.hud.firstChild.onclick = function () { ui.hud.classList.toggle('open'); };
  }
  function run() {
    ui.pill.style.display = 'none'; ui.hud.style.display = 'block';
    MP.onTable(function (m) { if (m.id === sess.matchId) board = m.scores || {}; });
    MP.onResume(function (m) { if (m.id === sess.matchId) { sess.me = m.myId; board = m.scores || {}; save(); } });
    MP.connect().catch(function () {});
    tick = setInterval(function () {
      if (!sess || finishing) return;
      var now = Date.now();
      if (now >= sess.endsAt) return finish();
      drawHud();
      if (MP.wallet().enabled && now >= sess.startsAt && now - lastWSync > 8000) { lastWSync = now; MP.syncWallet(WAL.balance()); }
      if (now >= sess.startsAt) { var pf = profit(); if (pf !== lastProfit && now - lastSent > 1500) { lastSent = now; lastProfit = pf; MP.score(sess.matchId, pf); } }
    }, 500);
    drawHud();
  }
  function showOver(html) { ui.overBox.innerHTML = html; ui.over.classList.add('on'); }
  async function finish() {
    finishing = true; clearInterval(tick); WAL.freeze();
    var pf = profit(); ui.hud.style.display = 'none';
    showOver('<h2>⏱ Time!</h2><div class="sub">Your profit: <b class="' + (pf >= 0 ? 'oclt-up' : 'oclt-down') + '">' + (pf >= 0 ? '+' : '') + money(pf) + '</b><br>Waiting for the final results…</div>');
    var st = null;
    for (var i = 0; i < 3 && !st; i++) { try { await MP.connect(); if (MP.wallet().enabled) await MP.syncWallet(WAL.balance()); st = await MP.report(sess.matchId, pf); } catch (e) { await new Promise(function (r) { setTimeout(r, 1500); }); } }
    if (!st) return showOver('<h2>Results delayed</h2><div class="sub">We could not reach the games server. Your payout (if you won) is saved and will be added to your wallet next time you open any game.</div><button class="oclt-go" id="ocltDone">OK</button>'), bind();
    settle(st);
  }
  function settle(st) {
    var mine = st.payouts[sess.me] || 0;
    if (mine && credited().indexOf(st.id) < 0) { WAL.adjust(mine); markCredited(st.id); }
    MP.ack(st.id);
    var ids = Object.keys(st.scores || {}).sort(function (a, b) { return st.scores[b] - st.scores[a]; });
    var title = st.refunded ? 'Tie · stake refunded' : (st.winner === sess.me ? '🏆 You won the pot!' : esc(nameOf(st.winner)) + ' takes the pot');
    var sub = st.refunded ? 'Scores were tied, so everyone got their entry back.' : (st.winner === sess.me ? '+' + money(mine) + ' paper money added to your wallet.' : 'Entry lost: ' + money(sess.stake) + '. Better luck next table.');
    showOver('<h2>' + title + '</h2><div class="sub">' + sub + '</div><div class="rk">' + ids.map(function (id, i) { return '<div><span>' + (i + 1) + '. ' + esc(nameOf(id)) + '</span><span>' + (st.scores[id] >= 0 ? '+' : '') + money(st.scores[id]) + '</span></div>'; }).join('') + '</div><button class="oclt-go" id="ocltDone">BACK TO THE GAME</button>');
    bind();
  }
  function bind() { var b = d.getElementById('ocltDone'); if (b) b.onclick = function () { clear(); location.reload(); }; }

  // payouts for tables that ended while the tab was closed
  MP.onClaims(function (items) {
    var n = 0, tot = 0;
    items.forEach(function (it) { if (credited().indexOf(it.matchId) < 0) { WAL.thaw(); WAL.adjust(it.amount); markCredited(it.matchId); n++; tot += it.amount; } MP.ack(it.matchId); });
    if (n && ui.over) { showOver('<h2>💰 Payout received</h2><div class="sub">+' + money(tot) + ' paper money from ' + (n > 1 ? n + ' live tables' : 'a live table') + ' you finished earlier.</div><button class="oclt-go" id="ocltDone2">OK</button>'); var b = d.getElementById('ocltDone2'); if (b) b.onclick = function () { location.reload(); }; }
  });

  function start() {
    build();
    if (sess) {
      if (Date.now() > sess.endsAt + 60000) { sess.over = true; clear(); MP.connect().catch(function () {}); }   // old table: claims (if any) arrive after connecting
      else run();
    }
  }
  w.OcTable = { active: function () { return !!sess; }, game: GAME };
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})(window, document);
