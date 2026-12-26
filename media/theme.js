/* OnyxCapital theme runtime — include in <head> (before paint) on every page. */
(function (w, d) {
  'use strict';
  if (w.OcTheme) return;
  var KEY = 'oc-theme', root = d.documentElement, listeners = [], cache = {};
  function read() { try { var v = w.localStorage.getItem(KEY); if (v === 'light' || v === 'dark') return v; } catch (e) {} return 'dark'; }
  function paintMeta(t) {
    var m = d.querySelector('meta[name="theme-color"]');
    if (!m && d.head) { m = d.createElement('meta'); m.name = 'theme-color'; d.head.appendChild(m); }
    if (m) m.setAttribute('content', t === 'light' ? '#F4F6FB' : '#07090F');
  }
  function apply(t, animate) {
    if (animate && !w.matchMedia('(prefers-reduced-motion:reduce)').matches) {
      root.classList.add('oc-switching'); clearTimeout(apply._t);
      apply._t = setTimeout(function () { root.classList.remove('oc-switching'); }, 260);
    }
    root.setAttribute('data-theme', t); cache = {};
    paintMeta(t);
    syncButtons(t);
    for (var i = 0; i < listeners.length; i++) { try { listeners[i](t); } catch (e) {} }
    try { w.dispatchEvent(new CustomEvent('oc-theme', { detail: t })); } catch (e) {}
    setTimeout(function () { try { w.dispatchEvent(new Event('resize')); } catch (e) {} }, 60);
  }
  function pushFrames(t) {
    for (var i = 0; i < w.frames.length; i++) {
      try { if (w.frames[i].OcTheme) w.frames[i].OcTheme.apply(t); } catch (e) {}
    }
  }
  function set(t) {
    if (t !== 'light' && t !== 'dark') return;
    try { w.localStorage.setItem(KEY, t); } catch (e) {}
    apply(t, true); pushFrames(t);
    try { if (w.parent && w.parent !== w && w.parent.OcTheme) w.parent.OcTheme.apply(t); } catch (e) {}
  }
  function toggle() { set(root.getAttribute('data-theme') === 'light' ? 'dark' : 'light'); }
  var SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><g class="oc-moon"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></g>' +
    '<g class="oc-sun"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></g></svg>';
  function syncButtons(t) {
    var bs = d.querySelectorAll('[data-oc-theme-toggle]');
    for (var i = 0; i < bs.length; i++) {
      bs[i].setAttribute('aria-pressed', t === 'light' ? 'true' : 'false');
      bs[i].setAttribute('aria-label', t === 'light' ? 'Switch to dark mode' : 'Switch to light mode');
      bs[i].setAttribute('title', t === 'light' ? 'Switch to dark mode' : 'Switch to light mode');
    }
  }
  function fill() {
    var bs = d.querySelectorAll('[data-oc-theme-toggle]');
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (!b._ocFilled) { b._ocFilled = true; if (!b.firstElementChild && !b.textContent.trim()) b.innerHTML = SVG; if (b.tagName === 'BUTTON' && !b.type) b.type = 'button'; }
    }
    syncButtons(root.getAttribute('data-theme'));
    return bs.length;
  }
  function init() {
    d.addEventListener('click', function (e) {
      var t = e.target && e.target.closest && e.target.closest('[data-oc-theme-toggle]');
      if (t) { e.preventDefault(); e.stopPropagation(); toggle(); }
    }, true);
    var n = fill();
    // pages without their own toggle get a floating one, but only at top level
    if (!n && w.top === w && d.body && !d.querySelector('[data-oc-no-float]')) {
      var b = d.createElement('button');
      b.className = 'oc-theme-toggle oc-floating'; b.setAttribute('data-oc-theme-toggle', ''); d.body.appendChild(b); fill();
    }
    if (w.MutationObserver && d.body) {
      var pend = 0;
      new MutationObserver(function () { if (pend) return; pend = setTimeout(function () { pend = 0; fill(); }, 120); })
        .observe(d.body, { childList: true, subtree: true });
    }
  }
  w.addEventListener('storage', function (e) { if (e.key === KEY && (e.newValue === 'light' || e.newValue === 'dark')) apply(e.newValue, true); });
  w.OcTheme = {
    get: function () { return root.getAttribute('data-theme') || 'dark'; },
    set: set, toggle: toggle, apply: function (t) { apply(t, true); },
    onChange: function (fn) { listeners.push(fn); },
    // read a token as a usable colour string, e.g. OcTheme.css('accent') or OcTheme.css('up-rgb')
    css: function (name) { return cache[name] || (cache[name] = getComputedStyle(root).getPropertyValue('--oc-' + name).trim()); },
    rgba: function (name, a) { var k = name + '|' + a; return cache[k] || (cache[k] = 'rgba(' + this.css(name + '-rgb').split(/\s+/).join(',') + ',' + a + ')'); }
  };
  root.setAttribute('data-theme', read()); paintMeta(read());
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', init); else init();
})(window, document);
