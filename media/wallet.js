/* OnyxCapital unified paper wallet + live-betting pause.
 * Every game stores its balance under localStorage 'onyx_bal'. Inside the app that key is routed to the
 * portfolio (OnyxHost.State().usdcBalance), so one paper balance is shared by trading and all games.
 * Outside the app (game opened on its own) it stays a plain local value. */
(function (w, d) {
  'use strict';
  if (w.OcWallet) return;
  var KEY = 'onyx_bal', LIVE_PAUSED = true, frozen = false;
  var proto = w.Storage && w.Storage.prototype, rawGet = proto.getItem, rawSet = proto.setItem;
  function findHost() {
    var x = w;
    for (var i = 0; i < 6; i++) {
      try { if (x.OnyxHost && x.OnyxHost.setBalance) return x.OnyxHost; } catch (e) {}
      if (x.parent === x) break; x = x.parent;
    }
    return null;
  }
  var listeners = [];
  function notify(v) { for (var i = 0; i < listeners.length; i++) { try { listeners[i](v); } catch (e) {} } }
  proto.getItem = function (k) {
    if (k === KEY && this === w.localStorage) {
      var h = findHost();
      if (h) { var b = h.getBalance(); if (isFinite(b)) return JSON.stringify(b); }
    }
    return rawGet.call(this, k);
  };
  proto.setItem = function (k, v) {
    if (k === KEY && this === w.localStorage) {
      if (frozen) return; // a live table has ended: the game may not change the balance any more
      var h = findHost(), n = parseFloat(JSON.parse(String(v)));
      if (isFinite(n) && n >= 0) { if (h) h.setBalance(n); notify(n); }
    }
    return rawSet.call(this, k, v);
  };
  w.OcWallet = {
    linked: function () { return !!findHost(); },
    balance: function () { var h = findHost(); if (h) return h.getBalance(); var raw = rawGet.call(w.localStorage, KEY); return raw === null ? 100 : (parseFloat(raw) || 0); },
    onChange: function (fn) { listeners.push(fn); },
    livePaused: LIVE_PAUSED,
    write: function (v) { v = Math.round(v * 100) / 100; if (frozen || !isFinite(v) || v < 0) return; var h = findHost(); if (h) h.setBalance(v); else rawSet.call(w.localStorage, KEY, JSON.stringify(v)); notify(v); },
    // live tables: change the balance even while frozen (entry fee / payout)
    adjust: function (delta) { var h = findHost(), v = Math.max(0, Math.round((this.balance() + delta) * 100) / 100); if (h) h.setBalance(v); else rawSet.call(w.localStorage, KEY, JSON.stringify(v)); notify(v); return v; },
    freeze: function () { frozen = true; }, thaw: function () { frozen = false; }, isFrozen: function () { return frozen; },
    // Real-money mode (paused). When it opens, the hub runs its region + age + risk check before allowing it.
    requestRealMoney: function () { try { (w.top || w.parent).postMessage({ type: 'oc-real-money-request' }, '*'); } catch (e) {} }
  };
  // ---- live (real-money) betting is paused until licensing ----
  function pause() {
    var bs = d.querySelectorAll('[data-m="live"],[data-mode="live"],#btn-mode-live,.oc-live-btn');
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i]; if (b._ocPaused) continue; b._ocPaused = true;
      b.disabled = true; b.setAttribute('aria-disabled', 'true'); b.classList.add('oc-paused');
      b.title = 'Live betting is paused until we are licensed. Paper-money play is open.';
    }
  }
  var st = d.createElement('style');
  st.textContent = '.oc-paused{opacity:.45!important;cursor:not-allowed!important;pointer-events:none}.oc-paused::after{content:" · PAUSED";font-size:.75em;letter-spacing:.04em}';
  (d.head || d.documentElement).appendChild(st);
  function start() { pause(); if (w.MutationObserver) new MutationObserver(pause).observe(d.body, { childList: true, subtree: true }); }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})(window, document);
