/* ONYXCAPITAL bet-mode switch. Adds a small "Bet with" button: Existing balance or Stellar test coin.
 * It ONLY records the choice. It never changes balances or game code.
 *
 * For a game to use it:
 *   if (window.OnyxMode && OnyxMode.isStellar()) { ...stellar path... } else { ...your old code, untouched... }
 *
 * Per page, add ONE meta tag in <head>:
 *   <meta name="onyx-stellar-ready" content="ready">   Stellar works on this page, user can choose
 *   <meta name="onyx-stellar-ready" content="soon">    (default) page stays on the existing balance
 *   <meta name="onyx-stellar-ready" content="only">    page is Stellar only (e.g. Stellar Bets)
 * Kill switch: open any page with ?betmode=off  (back on with ?betmode=on), or set window.ONYX_BET_MODE_OFF = true
 */
(function () {
  'use strict';
  if (window.OnyxMode) return;

  var KEY = 'onyx_bet_mode', OFFKEY = 'onyx_bet_mode_off';
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function del(k) { try { localStorage.removeItem(k); } catch (e) {} }

  try {
    var q = new URLSearchParams(location.search).get('betmode');
    if (q === 'off') set(OFFKEY, '1');
    if (q === 'on') del(OFFKEY);
  } catch (e) {}

  var killed = get(OFFKEY) === '1' || window.ONYX_BET_MODE_OFF === true;
  var meta = document.querySelector('meta[name="onyx-stellar-ready"]');
  var support = meta && /^(ready|soon|only)$/.test(meta.content) ? meta.content : 'soon';

  var listeners = [];
  var status = null; // {address, balance, symbol}

  function requested() { return get(KEY) === 'stellar' ? 'stellar' : 'classic'; }
  function effective() {
    if (killed) return 'classic';
    if (support === 'only') return 'stellar';
    if (support === 'soon') return 'classic';
    return requested();
  }

  var api = {
    get: effective,
    isStellar: function () { return effective() === 'stellar'; },
    support: function () { return support; },
    disabled: function () { return killed; },
    set: function (mode) {
      if (mode !== 'classic' && mode !== 'stellar') return false;
      if (killed || support !== 'ready') return false;
      set(KEY, mode);
      announce();
      render();
      return true;
    },
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    setStellarStatus: function (s) { status = s || null; render(); },
  };
  window.OnyxMode = api;

  function announce() {
    var m = effective();
    document.documentElement.setAttribute('data-onyx-bet-mode', m);
    var detail = { mode: m, support: support };
    listeners.slice().forEach(function (fn) { try { fn(detail); } catch (e) {} });
    try { window.dispatchEvent(new CustomEvent('onyx:bet-mode', { detail: detail })); } catch (e) {}
  }

  // Keep other open tabs in step
  window.addEventListener('storage', function (e) { if (e.key === KEY) { announce(); render(); } });

  announce();
  if (killed) return;

  // ---------- the button and panel (sealed in a shadow root so page styles cannot touch it) ----------
  var host = document.createElement('div');
  host.id = 'onyx-bet-mode';
  host.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:2147483000;';
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  root.innerHTML =
    '<style>' +
    ':host,*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}' +
    '.pill{display:flex;align-items:center;gap:8px;border:1px solid #3b4a63;background:#0f1726;color:#e8eefc;border-radius:999px;padding:9px 14px;font-size:13px;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.45)}' +
    '.dot{width:9px;height:9px;border-radius:50%;background:#7a8aa8}.stellar .dot{background:#4ade80}' +
    '.panel{display:none;position:absolute;left:0;bottom:46px;width:min(310px,calc(100vw - 28px));background:#0f1726;color:#e8eefc;border:1px solid #3b4a63;border-radius:14px;padding:12px;box-shadow:0 8px 28px rgba(0,0,0,.55)}' +
    '.open .panel{display:block}' +
    'h4{margin:0 0 8px;font-size:13px;color:#9fb0cf;font-weight:600}' +
    '.opt{display:block;width:100%;text-align:left;margin:6px 0;padding:10px;border-radius:10px;border:1px solid #2c3a52;background:#16213a;color:#e8eefc;cursor:pointer;font-size:13px}' +
    '.opt b{display:block;font-size:14px;margin-bottom:2px}.opt small{color:#9fb0cf}' +
    '.opt[aria-pressed=true]{border-color:#4ade80;background:#14301f}' +
    '.opt:disabled{opacity:.5;cursor:not-allowed}' +
    '.note{margin:8px 2px 0;font-size:12px;color:#9fb0cf;line-height:1.4}' +
    '.wal{margin:8px 2px 0;font-size:12px;color:#c8d4ee}.wal a{color:#7cc4ff}' +
    '</style>' +
    '<div class="wrap">' +
    '<div class="panel" role="dialog" aria-label="Bet with">' +
    '<h4>Bet with</h4>' +
    '<button class="opt" data-m="classic" aria-pressed="false"><b>Existing balance</b><small>Your current balance and games, unchanged.</small></button>' +
    '<button class="opt" data-m="stellar" aria-pressed="false"><b>Stellar test coin</b><small>Stakes and payouts use your passkey wallet on the Stellar testnet.</small></button>' +
    '<div class="note"></div><div class="wal"></div>' +
    '</div>' +
    '<button class="pill" aria-haspopup="dialog"><span class="dot"></span><span class="lbl"></span></button>' +
    '</div>';

  var wrap = root.querySelector('.wrap');
  var pill = root.querySelector('.pill');
  var lbl = root.querySelector('.lbl');
  var note = root.querySelector('.note');
  var wal = root.querySelector('.wal');
  var optC = root.querySelector('[data-m=classic]');
  var optS = root.querySelector('[data-m=stellar]');

  function short(a) { a = String(a || ''); return a.length > 12 ? a.slice(0, 6) + '...' + a.slice(-4) : a; }

  function render() {
    var m = effective();
    wrap.classList.toggle('stellar', m === 'stellar');
    lbl.textContent = 'Bet with: ' + (m === 'stellar' ? 'Stellar coin' : 'Existing');
    optC.setAttribute('aria-pressed', String(m === 'classic'));
    optS.setAttribute('aria-pressed', String(m === 'stellar'));
    optC.disabled = support !== 'ready';
    optS.disabled = support !== 'ready';
    note.textContent =
      support === 'soon' ? 'This page still uses the existing balance. Stellar is coming to it.' :
      support === 'only' ? 'This page uses the Stellar test coin.' :
      m === 'stellar' ? 'Your existing balance is untouched. Switch back any time.' : 'Pick Stellar to bet with your wallet coin instead.';
    wal.innerHTML = '';
    if (m === 'stellar') {
      if (status && status.address) {
        wal.textContent = 'Wallet ' + short(status.address) + (status.balance != null ? ' | ' + status.balance + ' ' + (status.symbol || 'XLM') : '');
      } else {
        wal.innerHTML = 'Not signed in. <a href="/stellar-bets#wallet">Open the Stellar wallet</a>';
      }
    }
  }

  pill.addEventListener('click', function (e) { e.stopPropagation(); wrap.classList.toggle('open'); });
  optC.addEventListener('click', function () { api.set('classic'); });
  optS.addEventListener('click', function () { api.set('stellar'); });
  document.addEventListener('click', function (e) { if (!host.contains(e.target)) wrap.classList.remove('open'); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') wrap.classList.remove('open'); });

  function mount() { if (!host.isConnected) document.body.appendChild(host); render(); }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
