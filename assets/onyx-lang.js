/* Onyx Capital - site-wide language switcher.
   Translates every visible word (text, placeholders, tooltips, button labels, page title) into the language the user picks,
   including text that appears later (live prices, chat, pop-ups). Works from a file on your computer and from your website.
   Add to a page with:  <script src="assets/onyx-lang.js" defer></script>   (games/ pages use ../assets/onyx-lang.js)
   Open the picker from anywhere:  OnyxLang.open()   or give any element the attribute  data-oc-lang-open
   Translation engine: by default the free Google Translate web endpoint. For a production site set
     window.ONYX_TRANSLATE_URL = "https://your-api/translate"   (POST {source,target,texts[]} -> {translations[]})
   so your own server can translate with a paid API and cache results for every user. */
(function () {
  'use strict';
  if (window.__ocLang) return;
  window.__ocLang = true;

  var KEY = 'oc_lang', CK = 'oc_trc1_';
  var LANGS = [
    ['en','English','English'],['es','Español','Spanish'],['fr','Français','French'],['de','Deutsch','German'],['pt','Português','Portuguese'],
    ['it','Italiano','Italian'],['nl','Nederlands','Dutch'],['ru','Русский','Russian'],['uk','Українська','Ukrainian'],['pl','Polski','Polish'],
    ['tr','Türkçe','Turkish'],['ar','العربية','Arabic'],['he','עברית','Hebrew'],['fa','فارسی','Persian'],['ur','اردو','Urdu'],
    ['hi','हिन्दी','Hindi'],['bn','বাংলা','Bengali'],['pa','ਪੰਜਾਬੀ','Punjabi'],['gu','ગુજરાતી','Gujarati'],['mr','मराठी','Marathi'],
    ['ta','தமிழ்','Tamil'],['te','తెలుగు','Telugu'],['kn','ಕನ್ನಡ','Kannada'],['ml','മലയാളം','Malayalam'],['ne','नेपाली','Nepali'],
    ['si','සිංහල','Sinhala'],['zh-CN','简体中文','Chinese (Simplified)'],['zh-TW','繁體中文','Chinese (Traditional)'],['ja','日本語','Japanese'],
    ['ko','한국어','Korean'],['vi','Tiếng Việt','Vietnamese'],['th','ไทย','Thai'],['id','Bahasa Indonesia','Indonesian'],['ms','Bahasa Melayu','Malay'],
    ['tl','Filipino','Filipino'],['sw','Kiswahili','Swahili'],['am','አማርኛ','Amharic'],['ha','Hausa','Hausa'],['yo','Yorùbá','Yoruba'],
    ['ig','Igbo','Igbo'],['zu','isiZulu','Zulu'],['xh','isiXhosa','Xhosa'],['af','Afrikaans','Afrikaans'],['so','Soomaali','Somali'],
    ['sn','chiShona','Shona'],['rw','Kinyarwanda','Kinyarwanda'],['mg','Malagasy','Malagasy'],['ny','Chichewa','Chichewa'],['st','Sesotho','Sesotho'],
    ['el','Ελληνικά','Greek'],['sv','Svenska','Swedish'],['no','Norsk','Norwegian'],['da','Dansk','Danish'],['fi','Suomi','Finnish'],
    ['is','Íslenska','Icelandic'],['cs','Čeština','Czech'],['sk','Slovenčina','Slovak'],['hu','Magyar','Hungarian'],['ro','Română','Romanian'],
    ['bg','Български','Bulgarian'],['sr','Српски','Serbian'],['hr','Hrvatski','Croatian'],['bs','Bosanski','Bosnian'],['sl','Slovenščina','Slovenian'],
    ['mk','Македонски','Macedonian'],['sq','Shqip','Albanian'],['lt','Lietuvių','Lithuanian'],['lv','Latviešu','Latvian'],['et','Eesti','Estonian'],
    ['be','Беларуская','Belarusian'],['ka','ქართული','Georgian'],['hy','Հայերեն','Armenian'],['az','Azərbaycan','Azerbaijani'],['kk','Қазақша','Kazakh'],
    ['uz','Oʻzbekcha','Uzbek'],['ky','Кыргызча','Kyrgyz'],['tg','Тоҷикӣ','Tajik'],['tk','Türkmençe','Turkmen'],['mn','Монгол','Mongolian'],
    ['ps','پښتو','Pashto'],['ku','Kurdî','Kurdish'],['sd','سنڌي','Sindhi'],['ug','ئۇيغۇرچە','Uyghur'],['my','မြန်မာ','Burmese'],
    ['km','ខ្មែរ','Khmer'],['lo','ລາວ','Lao'],['jv','Basa Jawa','Javanese'],['su','Basa Sunda','Sundanese'],['ceb','Cebuano','Cebuano'],
    ['ca','Català','Catalan'],['eu','Euskara','Basque'],['gl','Galego','Galician'],['ga','Gaeilge','Irish'],['cy','Cymraeg','Welsh'],
    ['gd','Gàidhlig','Scottish Gaelic'],['mt','Malti','Maltese'],['lb','Lëtzebuergesch','Luxembourgish'],['fy','Frysk','Frisian'],['eo','Esperanto','Esperanto'],
    ['la','Latina','Latin'],['ht','Kreyòl Ayisyen','Haitian Creole'],['haw','ʻŌlelo Hawaiʻi','Hawaiian'],['mi','Māori','Maori'],['sm','Gagana Samoa','Samoan'],
    ['yi','ייִדיש','Yiddish'],['tt','Татарча','Tatar'],['co','Corsu','Corsican'],['hmn','Hmong','Hmong'],['or','ଓଡ଼ିଆ','Odia']
  ];
  var RTL = { ar: 1, he: 1, fa: 1, ur: 1, ps: 1, sd: 1, ug: 1, yi: 1 };
  var cur = 'en', active = false, isTop = (window.top === window.self);
  var token = 0, cache = {}, origText = new WeakMap(), applied = new WeakMap(), origAttr = new WeakMap(), appliedAttr = new WeakMap();
  var observer = null, queue = [], qTimer = null, failedOnce = false, saveTimer = null;
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  var SKIP = 'script,style,noscript,textarea,code,pre,svg,canvas,[translate="no"],.notranslate,[contenteditable=""],[contenteditable="true"]';

  function getSaved() { try { return localStorage.getItem(KEY) || 'en'; } catch (e) { return 'en'; } }
  function save(l) { try { localStorage.setItem(KEY, l); } catch (e) {} }
  function loadCache(l) { if (cache[l]) return; try { cache[l] = JSON.parse(localStorage.getItem(CK + l) || '{}'); } catch (e) { cache[l] = {}; } }
  function saveCache(l) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { var s = JSON.stringify(cache[l] || {}); if (s.length > 900000) { cache[l] = {}; s = '{}'; } localStorage.setItem(CK + l, s); } catch (e) {}
    }, 800);
  }

  function toast(msg, ms) {
    if (!isTop) return;
    var old = document.getElementById('ocLangToast'); if (old) old.remove();
    var t = document.createElement('div');
    t.id = 'ocLangToast'; t.className = 'notranslate'; t.setAttribute('translate', 'no'); t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom));transform:translateX(-50%);max-width:88vw;background:#14141a;color:#f6f1e4;border:1px solid rgba(217,171,63,.55);padding:10px 16px;border-radius:12px;font:600 13px system-ui,sans-serif;z-index:2147483647;box-shadow:0 10px 30px rgba(0,0,0,.6)';
    document.body.appendChild(t);
    if (ms) setTimeout(function () { try { t.remove(); } catch (e) {} }, ms);
  }
  function clearToast() { var t = document.getElementById('ocLangToast'); if (t) t.remove(); }

  function setDir(l) {
    var de = document.documentElement;
    if (RTL[l]) { de.setAttribute('dir', 'rtl'); de.setAttribute('data-oc-rtl', '1'); }
    else if (de.getAttribute('data-oc-rtl')) { de.removeAttribute('dir'); de.removeAttribute('data-oc-rtl'); }
  }

  /* ---------- what to translate ---------- */
  function norm(s) { return s.trim().replace(/\s+/g, ' '); }
  function worth(s) {
    var t = s.trim();
    if (t.length < 2 || t.length > 1500) return false;
    if (!/[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(t)) return false;
    if (/^[A-Z0-9]{2,6}$/.test(t)) return false;                       /* tickers like BTC, USDT */
    if (/^(https?:\/\/|www\.|0x[0-9a-fA-F]{6,}|[\w.+-]+@[\w-]+\.)/i.test(t)) return false;
    if (/^[\d\s.,:%$+\-\u2212\u25B2\u25BC\/]+[A-Za-z]{0,2}$/.test(t)) return false;   /* 24h, 3.5%, $12.00 */
    return true;
  }
  function inSkipped(el) { try { return !!(el && el.closest && el.closest(SKIP)); } catch (e) { return false; } }

  function collect(root) {
    var items = [];
    if (!root) return items;
    if (root.nodeType === 3) {
      if (root.parentNode && !inSkipped(root.parentNode) && applied.get(root) !== root.nodeValue && worth(root.nodeValue)) items.push({ t: 'n', node: root, text: root.nodeValue });
      return items;
    }
    if (root.nodeType !== 1 || inSkipped(root)) return items;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n;
    while ((n = w.nextNode())) {
      if (applied.get(n) === n.nodeValue) continue;
      if (!worth(n.nodeValue)) continue;
      if (inSkipped(n.parentNode)) continue;
      items.push({ t: 'n', node: n, text: n.nodeValue });
    }
    var els = root.querySelectorAll('[placeholder],[title],[aria-label],[alt],input[type=button],input[type=submit]');
    var list = [root].concat([].slice.call(els));
    list.forEach(function (el) {
      if (inSkipped(el)) return;
      var names = ATTRS.slice(); if (el.tagName === 'INPUT' && /^(button|submit)$/i.test(el.type)) names.push('value');
      names.forEach(function (a) {
        var v = el.getAttribute && el.getAttribute(a);
        if (!v || !worth(v)) return;
        var ap = appliedAttr.get(el); if (ap && ap[a] === v) return;
        items.push({ t: 'a', node: el, attr: a, text: v });
      });
    });
    return items;
  }

  function applyItems(items, lang) {
    var c = cache[lang] || {};
    items.forEach(function (it) {
      var tr = c[norm(it.text)];
      if (!tr) return;
      if (it.t === 'n') {
        if (!it.node.parentNode) return;
        var curv = it.node.nodeValue; if (norm(curv) !== norm(it.text)) return;   /* page changed it meanwhile */
        origText.set(it.node, curv);
        var lead = curv.match(/^\s*/)[0], trail = curv.match(/\s*$/)[0];
        it.node.nodeValue = lead + tr + trail; applied.set(it.node, it.node.nodeValue);
      } else {
        var el = it.node; if (el.getAttribute(it.attr) !== it.text) return;
        var o = origAttr.get(el) || {}; o[it.attr] = it.text; origAttr.set(el, o);
        el.setAttribute(it.attr, tr);
        var ap = appliedAttr.get(el) || {}; ap[it.attr] = tr; appliedAttr.set(el, ap);
      }
    });
  }

  function restoreAll() {
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, nodes = [];
    while ((n = w.nextNode())) { if (origText.has(n)) nodes.push(n); }
    nodes.forEach(function (x) { if (applied.get(x) === x.nodeValue) x.nodeValue = origText.get(x); origText.delete(x); applied.delete(x); });
    [].slice.call(document.querySelectorAll('*')).forEach(function (el) {
      var o = origAttr.get(el); if (!o) return;
      var ap = appliedAttr.get(el) || {};
      Object.keys(o).forEach(function (a) { if (el.getAttribute(a) === ap[a]) el.setAttribute(a, o[a]); });
      origAttr.delete(el); appliedAttr.delete(el);
    });
    if (document.documentElement.getAttribute('data-oc-title')) { document.title = document.documentElement.getAttribute('data-oc-title'); document.documentElement.removeAttribute('data-oc-title'); }
  }

  /* ---------- translation requests ---------- */
  function gtxBatch(texts, lang) {
    var q = texts.join('\n');
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=' + encodeURIComponent(lang) + '&dt=t&q=' + encodeURIComponent(q);
    return fetch(url).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }).then(function (d) {
      var full = (d[0] || []).map(function (s) { return s[0] || ''; }).join('');
      var parts = full.split('\n');
      if (parts.length === texts.length) return parts.map(function (x) { return x.trim(); });
      if (texts.length === 1) return [full.trim()];
      throw new Error('split mismatch');
    });
  }
  function translateBatch(texts, lang) {
    if (window.ONYX_TRANSLATE_URL) {
      return fetch(window.ONYX_TRANSLATE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'en', target: lang, texts: texts }) })
        .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
        .then(function (d) { if (!d || !d.translations || d.translations.length !== texts.length) throw new Error('bad reply'); return d.translations; });
    }
    return gtxBatch(texts, lang).catch(function (e) {
      if (texts.length === 1) throw e;
      return Promise.all(texts.map(function (t) { return gtxBatch([t], lang).then(function (a) { return a[0]; }); }));   /* one by one */
    });
  }
  function makeBatches(list) {
    var out = [], cur2 = [], len = 0;
    list.forEach(function (s) {
      var l = encodeURIComponent(s).length + 3;
      if (cur2.length && (len + l > 1500 || cur2.length >= 30)) { out.push(cur2); cur2 = []; len = 0; }
      cur2.push(s); len += l;
    });
    if (cur2.length) out.push(cur2);
    return out;
  }
  function fetchAll(uniq, lang, tk, onBatch) {
    var batches = makeBatches(uniq), idx = 0, running = 0;
    return new Promise(function (resolve) {
      function next() {
        if (tk !== token) { return resolve(); }
        while (running < 4 && idx < batches.length) {
          (function (b) {
            running++;
            translateBatch(b, lang).then(function (arr) {
              b.forEach(function (s, i) { if (arr[i]) cache[lang][s] = arr[i]; });
              saveCache(lang); if (onBatch) onBatch();
            }).catch(function () {
              if (!failedOnce) { failedOnce = true; toast('Could not reach the translation service. Check your internet connection.', 5000); }
            }).then(function () { running--; if (idx >= batches.length && running === 0) resolve(); else next(); });
          })(batches[idx++]);
        }
        if (idx >= batches.length && running === 0) resolve();
      }
      next();
    });
  }

  function translateRoot(root, lang, tk) {
    var items = collect(root);
    if (!items.length) return Promise.resolve();
    applyItems(items, lang);                                           /* cached ones appear instantly */
    var seen = {}, uniq = [], hid = [];
    items.forEach(function (it) {
      var k = norm(it.text); if (cache[lang][k] || seen[k]) return; seen[k] = 1;
      var el = it.t === 'n' ? it.node.parentElement : it.node, vis = !!(el && el.getClientRects && el.getClientRects().length);
      (vis ? uniq : hid).push(k);                                      /* what the user can see goes first */
    });
    uniq = uniq.concat(hid);
    if (!uniq.length) return Promise.resolve();
    if (uniq.length > 25) toast('Translating…');
    return fetchAll(uniq, lang, tk, function () { if (tk === token) applyItems(items, lang); }).then(function () { if (tk === token) { applyItems(items, lang); clearToast(); } });
  }

  function translateTitle(lang, tk) {
    var t = document.title; if (!t || !worth(t)) return;
    var de = document.documentElement; if (!de.getAttribute('data-oc-title')) de.setAttribute('data-oc-title', t);
    var src = de.getAttribute('data-oc-title'), k = norm(src);
    var done = function () { if (tk === token && cache[lang][k]) document.title = cache[lang][k]; };
    if (cache[lang][k]) return done();
    fetchAll([k], lang, tk, done).then(done);
  }

  function startObserver() {
    if (observer || !window.MutationObserver) return;
    observer = new MutationObserver(function (muts) {
      if (!active) return;
      muts.forEach(function (m) {
        if (m.type === 'characterData') queue.push(m.target);
        else (m.addedNodes || []).forEach(function (n) { if (n.nodeType === 1 || n.nodeType === 3) queue.push(n); });
      });
      if (qTimer) return;
      qTimer = setTimeout(function () {
        qTimer = null; var q = queue; queue = []; var tk = token, l = cur;
        q.forEach(function (n) { if (n.isConnected !== false) translateRoot(n, l, tk); });
      }, 250);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function apply(l) {
    cur = l; save(l); setDir(l); updateBtns(); token++; failedOnce = false;
    if (l === 'en') {
      active = false; if (observer) { observer.disconnect(); observer = null; }
      queue = []; restoreAll(); clearToast(); return;
    }
    loadCache(l); active = true;
    var tk = token;
    translateRoot(document.body, l, tk);
    translateTitle(l, tk);
    startObserver();
  }

  /* ---------- picker UI ---------- */
  var panel, listEl, qEl, mainBtn;
  var GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.8 4 5.8 4 9s-1.4 6.2-4 9c-2.6-2.8-4-5.8-4-9s1.4-6.2 4-9z"/></svg>';

  function injectCss() {
    if (document.getElementById('ocLangCss')) return;
    var s = document.createElement('style'); s.id = 'ocLangCss';
    s.textContent =
      '#ocLangBtn{position:fixed;top:calc(10px + env(safe-area-inset-top));right:calc(10px + env(safe-area-inset-right));z-index:2147483000;width:38px;height:38px;border-radius:50%;border:1px solid rgba(217,171,63,.55);background:rgba(14,16,20,.82);color:#f6e4a6;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}' +
      '#ocLangBtn svg,.oc-lang-inline svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2}' +
      '.oc-lang-inline{margin-right:2px}' +
      '.bb-top-actions{gap:6px}.bb-top-actions .oc-theme-toggle,.bb-top-actions .oc-lang-inline{width:30px;height:30px}.bb-link,.bb-pill-sm{white-space:nowrap}' +
      '#ocLangPanel{position:fixed;inset:0;z-index:2147483600;display:none;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.66);font-family:system-ui,sans-serif}' +
      '#ocLangPanel.open{display:flex}' +
      '#ocLangSheet{width:100%;max-width:520px;max-height:82vh;display:flex;flex-direction:column;background:#0e1014;border:1px solid rgba(217,171,63,.4);border-radius:18px 18px 0 0;color:#eaeaea;overflow:hidden}' +
      '@media(min-width:700px){#ocLangPanel{align-items:center}#ocLangSheet{border-radius:18px}}' +
      '#ocLangHead{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 8px;font-weight:800;font-size:16px;color:#f6e4a6}' +
      '#ocLangX{background:none;border:0;color:#fff;font-size:24px;line-height:1;cursor:pointer;padding:2px 8px}' +
      '#ocLangQ{margin:4px 16px 10px;padding:11px 14px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:#171a21;color:#fff;font-size:15px;outline:none}' +
      '#ocLangList{overflow:auto;padding:0 8px 14px;-webkit-overflow-scrolling:touch}' +
      '#ocLangList button{display:flex;width:100%;align-items:center;justify-content:space-between;text-align:left;padding:12px;margin:2px 0;border-radius:10px;border:0;background:transparent;color:#eaeaea;font-size:15px;cursor:pointer}' +
      '#ocLangList button small{color:#8b93a1;font-size:12px;margin-left:10px}' +
      '#ocLangList button:hover,#ocLangList button:focus{background:#1b1710}' +
      '#ocLangList button.on{background:rgba(217,171,63,.22);color:#fff;font-weight:700}' +
      '#ocLangNote{padding:8px 16px 14px;color:#8b93a1;font-size:11px;border-top:1px solid rgba(255,255,255,.08)}';
    document.head.appendChild(s);
  }
  function updateBtns() {
    var t = nameOf(cur) + ' - change language';
    [].slice.call(document.querySelectorAll('.oc-lang-inline,#ocLangBtn')).forEach(function (b) { b.title = t; b.setAttribute('aria-label', t); });
  }
  function nameOf(l) { for (var i = 0; i < LANGS.length; i++) if (LANGS[i][0] === l) return LANGS[i][1]; return l; }
  function renderList(filter) {
    var f = (filter || '').trim().toLowerCase(), h = '';
    LANGS.forEach(function (x) {
      if (f && x[1].toLowerCase().indexOf(f) < 0 && x[2].toLowerCase().indexOf(f) < 0 && x[0].toLowerCase().indexOf(f) < 0) return;
      h += '<button type="button" data-l="' + x[0] + '"' + (x[0] === cur ? ' class="on"' : '') + '><span>' + x[1] + '</span><small>' + x[2] + '</small></button>';
    });
    listEl.innerHTML = h || '<div style="padding:18px;color:#8b93a1">No language found</div>';
  }
  function openPanel() { if (!panel) return; renderList(''); qEl.value = ''; panel.classList.add('open'); setTimeout(function () { try { qEl.focus(); } catch (e) {} }, 60); }
  function closePanel() { if (panel) panel.classList.remove('open'); }
  function choose(l) { apply(l); broadcast(l); closePanel(); }

  /* put a globe button right next to the light/dark toggle wherever the page has one in its header; otherwise float it */
  function ensureInline() {
    var tg = [].slice.call(document.querySelectorAll('[data-oc-theme-toggle]'));
    var placed = 0;
    tg.forEach(function (t) {
      var pos = getComputedStyle(t).position;
      if (pos === 'fixed' || pos === 'absolute') return;
      var prev = t.previousElementSibling;
      if (prev && prev.classList.contains('oc-lang-inline')) { placed++; return; }
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'oc-theme-toggle oc-lang-inline notranslate'; b.setAttribute('translate', 'no'); b.innerHTML = GLOBE;
      b.addEventListener('click', openPanel);
      t.parentNode.insertBefore(b, t); placed++;
    });
    var fl = document.getElementById('ocLangBtn');
    if (placed && fl) fl.style.display = 'none';
    else if (!placed && fl) fl.style.display = '';
    updateBtns();
  }

  function buildUI() {
    if (!isTop || document.getElementById('ocLangPanel')) return;
    injectCss();
    mainBtn = document.createElement('button');
    mainBtn.id = 'ocLangBtn'; mainBtn.type = 'button'; mainBtn.className = 'notranslate'; mainBtn.setAttribute('translate', 'no'); mainBtn.innerHTML = GLOBE;
    mainBtn.style.display = 'none';
    mainBtn.addEventListener('click', openPanel);
    document.body.appendChild(mainBtn);
    panel = document.createElement('div');
    panel.id = 'ocLangPanel'; panel.className = 'notranslate'; panel.setAttribute('translate', 'no');
    panel.innerHTML = '<div id="ocLangSheet" role="dialog" aria-label="Choose language"><div id="ocLangHead"><span>Language</span><button id="ocLangX" type="button" aria-label="Close">&times;</button></div>' +
      '<input id="ocLangQ" type="search" placeholder="Search language" autocomplete="off"><div id="ocLangList"></div>' +
      '<div id="ocLangNote">Every word on the platform is translated automatically, so wording may not be perfect. Needs an internet connection.</div></div>';
    document.body.appendChild(panel);
    listEl = panel.querySelector('#ocLangList'); qEl = panel.querySelector('#ocLangQ');
    qEl.addEventListener('input', function () { renderList(qEl.value); });
    listEl.addEventListener('click', function (e) { var b = e.target.closest('button[data-l]'); if (b) choose(b.getAttribute('data-l')); });
    panel.querySelector('#ocLangX').addEventListener('click', closePanel);
    panel.addEventListener('click', function (e) { if (e.target === panel) closePanel(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePanel(); });
    document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-oc-lang-open]'); if (t) { e.preventDefault(); openPanel(); } });
    ensureInline();
    var n = 0, iv = setInterval(function () { ensureInline(); if (++n > 20) clearInterval(iv); }, 500);   /* the phone header is built a moment after load */
    if (window.MutationObserver) {
      var pend = null;
      new MutationObserver(function () { if (pend) return; pend = setTimeout(function () { pend = null; ensureInline(); }, 400); }).observe(document.body, { childList: true, subtree: true });
    }
  }

  /* ---------- sync with the game frames inside the page ---------- */
  function broadcast(l) {
    for (var i = 0; i < window.frames.length; i++) { try { window.frames[i].postMessage({ type: 'oc-lang', lang: l }, '*'); } catch (e) {} }
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'oc-lang' && d.lang && d.lang !== cur) { apply(d.lang); broadcast(d.lang); }
    else if (d.type === 'oc-lang-req' && e.source) { try { e.source.postMessage({ type: 'oc-lang', lang: cur }, '*'); } catch (err) {} }
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY && e.newValue && e.newValue !== cur) { apply(e.newValue); broadcast(e.newValue); } });

  function init() {
    cur = getSaved();
    buildUI();
    if (cur !== 'en') apply(cur);
    if (!isTop) { try { window.parent.postMessage({ type: 'oc-lang-req' }, '*'); } catch (e) {} }
  }

  window.OnyxLang = { open: openPanel, set: choose, get: function () { return cur; }, languages: LANGS };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
