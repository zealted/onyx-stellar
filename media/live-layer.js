/* OnyxCapital live layer: every game shows who else is playing right now, a live win feed and today's top winners
 * (paper money, open to players in every country). Needs the games server (assets/mp-config.js); silent until connected.
 * Results are inferred from balance changes, so no game code has to be touched. */
(function (w, d) {
  'use strict';
  if (w.OcLive || !w.OnyxMP || !w.OnyxMP.configured()) return;
  var game = (w.location.pathname.split('/').pop() || 'hub').replace(/\.html$/, '').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'hub';
  if (game.length < 2) game = 'hub';
  var nice = function (g) { return g.replace(/[-_]/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); };
  w.OcLive = true;
  var css = d.createElement('style');
  css.textContent = '.ocl{position:fixed;left:10px;bottom:10px;z-index:2147482000;font:600 11px Inter,system-ui,sans-serif;color:var(--oc-text);display:flex;flex-direction:column;gap:6px;align-items:flex-start;pointer-events:none}' +
    '.ocl>*{pointer-events:auto}.ocl-pill{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:rgb(var(--oc-bg-2-rgb)/.92);border:1px solid var(--oc-line-2);cursor:pointer;backdrop-filter:blur(6px)}' +
    '.ocl-dot{width:7px;height:7px;border-radius:50%;background:var(--oc-up);box-shadow:0 0 8px var(--oc-up)}' +
    '.ocl-toast{padding:6px 10px;border-radius:10px;background:rgb(var(--oc-bg-2-rgb)/.95);border:1px solid var(--oc-line-2);max-width:260px;animation:ocl-in .25s ease}' +
    '.ocl-toast b.up{color:var(--oc-up)}.ocl-toast b.dn{color:var(--oc-down)}' +
    '.ocl-panel{width:230px;padding:10px;border-radius:12px;background:rgb(var(--oc-bg-2-rgb)/.97);border:1px solid var(--oc-line-2);box-shadow:0 8px 28px rgb(var(--oc-shade-rgb)/calc(.4 * var(--oc-shade-k)))}' +
    '.ocl-panel h4{margin:0 0 6px;font-size:11px;letter-spacing:.08em;color:var(--oc-accent);text-transform:uppercase}.ocl-row{display:flex;justify-content:space-between;gap:8px;padding:2px 0}' +
    '.ocl-row span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ocl-note{margin-top:6px;color:var(--oc-dim);font-weight:500}' +
    '@keyframes ocl-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}@media (max-width:520px){.ocl{bottom:72px}}';
  d.head.appendChild(css);
  var root = d.createElement('div'); root.className = 'ocl'; root.setAttribute('data-oc-no-float', '');
  var panel = d.createElement('div'); panel.className = 'ocl-panel'; panel.style.display = 'none';
  var toasts = d.createElement('div'); toasts.style.cssText = 'display:flex;flex-direction:column;gap:6px;align-items:flex-start';
  var pill = d.createElement('div'); pill.className = 'ocl-pill'; pill.innerHTML = '<span class="ocl-dot"></span><span id="oclTxt">connecting…</span>';
  root.append(panel, toasts, pill); pill.hidden = true;
  var pres = null, board = null;
  function money(n) { return (n > 0 ? '+' : '') + n.toFixed(2); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function paint() {
    if (!pres) return; pill.hidden = false;
    var here = (pres.byGame && pres.byGame[game]) || 0;
    pill.querySelector('#oclTxt').textContent = pres.online + ' online' + (game !== 'hub' && here ? ' · ' + here + ' here' : '');
    var rows = (board && board.top || []).map(function (r, i) { return '<div class="ocl-row"><span>' + (i + 1) + '. ' + esc(r.name) + '</span><span style="color:var(--oc-' + (r.net >= 0 ? 'up' : 'down') + ')">' + money(r.net) + '</span></div>'; }).join('') || '<div class="ocl-note">No results yet today.</div>';
    panel.innerHTML = '<h4>Top winners today</h4>' + rows + '<div class="ocl-note">Paper money · open to players everywhere</div>';
  }
  function toast(html) { var t = d.createElement('div'); t.className = 'ocl-toast'; t.innerHTML = html; toasts.appendChild(t); while (toasts.children.length > 2) toasts.firstChild.remove(); setTimeout(function () { t.remove(); }, 4500); }
  pill.onclick = function () { panel.style.display = panel.style.display === 'none' ? 'block' : 'none'; if (panel.style.display === 'block') paint(); };
  var lastToast = 0;
  w.OnyxMP.presence(function (m) { pres = m; paint(); });
  w.OnyxMP.onBoard(function (m) { board = m; if (m.recent) m.recent.slice(-1).forEach(function () {}); paint(); });
  w.OnyxMP.onFeed(function (m) { var n = Date.now(); if (n - lastToast < 3500) return; lastToast = n;
    toast('<b>' + esc(m.name) + '</b> ' + (m.net > 0 ? 'won <b class="up">' + money(m.net) + '</b>' : 'lost <b class="dn">' + m.net.toFixed(2) + '</b>') + ' · ' + esc(nice(m.game))); });
  w.OnyxMP.join(game);
  // infer round results from balance movement: net of a burst of changes, reported once things go quiet
  var base = null, timer = null;
  function onBal(v) {
    if (base === null) base = w.OcWallet && w.OcWallet.lastSeen != null ? w.OcWallet.lastSeen : v;
    clearTimeout(timer); timer = setTimeout(function () { var net = v - base; base = null; if (Math.abs(net) >= 0.01) w.OnyxMP.feed(game, +net.toFixed(2)); }, 6000);
    w.OcWallet.lastSeen = v;
  }
  if (w.OcWallet) { w.OcWallet.lastSeen = w.OcWallet.balance(); w.OcWallet.onChange(onBal); }
  function mount() { d.body.appendChild(root); } if (d.body) mount(); else d.addEventListener('DOMContentLoaded', mount);
})(window, document);
