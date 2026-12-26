(function () {
  'use strict';
  var BK = 'onyx_paper_balance', OK = 'onyx_paper_bets', MK = 'onyx_stellar_view';
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function bal() { return load(BK, 10000); }
  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text) e.textContent = text; return e; }
  var root = document.getElementById('root');

  // Other pages: show the shared paper balance, linking to the demo
  if (!root || !document.getElementById('wallet')) {
    return;
  }

  var st = document.createElement('style');
  st.textContent = '.pb-tabs{display:flex;gap:4px;padding:4px;margin-bottom:16px;background:var(--midnight);border:1px solid var(--line);border-radius:14px}'
    + '.pb-tabs button{flex:1;padding:11px;border:0;border-radius:10px;background:none;color:var(--muted);font:700 13px Sora,sans-serif;cursor:pointer}'
    + '.pb-tabs button.on{background:var(--ice-soft);color:var(--ice);box-shadow:inset 0 0 0 1px var(--line-hi)}'
    + '.pb-box{gap:12px;padding:18px;background:var(--panel);border:1px solid var(--line);border-radius:16px;color:var(--text)}'
    + '.pb-box b{font:700 22px "JetBrains Mono",monospace;color:var(--ice)}'
    + '.pb-box select,.pb-box input,.pb-box button{box-sizing:border-box;width:100%;padding:13px 14px;border-radius:12px;border:1px solid var(--line);background:var(--midnight);color:var(--text);font:600 14px "Plus Jakarta Sans",sans-serif;color-scheme:dark}'
    + '.pb-box select:focus,.pb-box input:focus{outline:0;border-color:var(--cool)}'
    + '.pb-box button{cursor:pointer}.pb-box button.pb-go{background:linear-gradient(180deg,var(--ice),var(--cool));color:#111;border:0;font-weight:800}'
    + '.pb-box button.pb-reset{background:none;border:0;color:var(--muted);font-size:12px;padding:4px}'
    + '.pb-list{font:12px/1.9 "JetBrains Mono",monospace;color:var(--muted)}';
  document.head.appendChild(st);
  var q = new URLSearchParams(location.search).get('mode');
  var mode = q === 'demo' || q === 'testnet' ? q : load(MK, 'demo');
  var bar = el('div'), box = el('div');
  bar.className = 'pb-tabs'; box.className = 'pb-box';
  var tabs = { demo: el('button', '', 'Demo (10k paper)'), testnet: el('button', '', 'Stellar testnet (XLM)') };
  Object.keys(tabs).forEach(function (m) { tabs[m].type = 'button'; tabs[m].onclick = function () { setMode(m); }; bar.appendChild(tabs[m]); });
  root.parentNode.insertBefore(bar, root);
  root.parentNode.insertBefore(box, root);

  var money = el('b'), side = el('select'), target = el('input'), stake = el('input'), mins = el('select');
  var go = el('button', '', 'Place demo bet'), reset = el('button', '', 'Reset to 10,000'), msg = el('div'), list = el('div');
  [['above', 'BTC at or above'], ['below', 'BTC below']].forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; side.appendChild(x); });
  [1, 5, 15, 60].forEach(function (n) { var x = el('option', '', n + ' min'); x.value = n; mins.appendChild(x); });
  target.type = stake.type = 'number'; target.placeholder = 'Target price (USD)'; stake.placeholder = 'Stake';
  go.type = reset.type = 'button';
  [money, side, target, stake, mins, go, msg, list, reset].forEach(function (n) { box.appendChild(n); });

  go.className = 'pb-go'; reset.className = 'pb-reset'; list.className = 'pb-list';

  function setMode(m) {
    mode = m; save(MK, m);
    box.style.display = m === 'demo' ? 'grid' : 'none';
    root.style.display = m === 'demo' ? 'none' : '';
    Object.keys(tabs).forEach(function (k) { tabs[k].classList.toggle('on', k === m); });
  }

  // Middle price of three sources; refuses if they are more than 5% apart
  function price() {
    function get(url, pick) { return fetch(url).then(function (r) { return r.json(); }).then(function (j) { return Number(pick(j)); }).catch(function () { return NaN; }); }
    return Promise.all([
      get('https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT', function (j) { return j.price; }),
      get('https://api.coinbase.com/v2/prices/BTC-USD/spot', function (j) { return j.data.amount; }),
      get('https://api.kraken.com/0/public/Ticker?pair=XBTUSD', function (j) { return j.result.XXBTZUSD.c[0]; })
    ]).then(function (all) {
      var p = all.filter(function (n) { return n > 0; }).sort(function (x, y) { return x - y; });
      if (p.length < 2 || (p[p.length - 1] - p[0]) / p[0] > 0.05) return null;
      return p.length === 3 ? p[1] : (p[0] + p[1]) / 2;
    });
  }

  function draw() {
    money.textContent = 'Paper balance: ' + bal().toFixed(2);
    list.textContent = '';
    load(OK, []).slice(-8).reverse().forEach(function (b) {
      var left = Math.max(0, Math.ceil((b.end - Date.now()) / 1000));
      list.appendChild(el('div', '', b.side + ' ' + b.target + ' · stake ' + b.stake + ' · ' + (b.result || left + 's left')));
    });
  }

  go.onclick = function () {
    var s = Number(stake.value), t = Number(target.value);
    if (!(s > 0 && t > 0)) { msg.textContent = 'Enter a target and a stake.'; return; }
    if (s > bal()) { msg.textContent = 'Not enough paper balance.'; return; }
    var bets = load(OK, []);
    bets.push({ side: side.value, target: t, stake: s, end: Date.now() + mins.value * 60000 });
    save(BK, bal() - s); save(OK, bets.slice(-30)); msg.textContent = ''; draw();
  };
  reset.onclick = function () { save(BK, 10000); save(OK, []); draw(); };

  var busy = false;
  setInterval(function () {
    draw();
    var due = function (b) { return !b.result && Date.now() >= b.end; };
    if (busy || !load(OK, []).some(due)) return;
    busy = true;
    price().then(function (p) {
      var bets = load(OK, []), money_ = bal();
      bets.filter(due).forEach(function (b) {
        // A late check cannot know the deadline price, so refund
        if (p === null && Date.now() - b.end < 60000) return;
        if (p === null || Date.now() - b.end > 60000) { money_ += b.stake; b.result = 'refunded'; return; }
        var won = b.side === 'above' ? p >= b.target : p < b.target;
        if (won) money_ += b.stake * 2;
        b.result = (won ? 'WON' : 'LOST') + ' at ' + p.toFixed(2);
      });
      save(BK, money_); save(OK, bets); busy = false; draw();
    });
  }, 1000);
  setMode(mode); draw();
})();
