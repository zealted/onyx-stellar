/* Rules page, then settings page, for demo play. Live rounds skip it. */
(function () {
  if (window.name === 'onyx-live' || /[?&]live=1/.test(location.search)) return;
  var G = { 'aether-cipher-arena': ['Aether Cipher Arena', 'aether', 'Guess a number from 0 to 100 each round. Timeouts, duplicates and the farthest are out. Last one wins.'], 'grand-pot-piano-royale': ['Piano Royale', 'piano', 'Hit the falling tiles. Empty stamina knocks you out. Last one standing wins.'],
    'coin-flip': ['Coin Flip', 'coin', 'Two players flip. The winning side takes the pot.'], 'reaction-duel': ['Reaction Duel', 'reaction', 'Wait for GO, then press. The fastest player wins.'],
    'rock-paper-scissors': ['Rock Paper Scissors', 'rps', 'Two players pick. Rock beats scissors, scissors beats paper, paper beats rock.'], 'aviator-showdown': ['Aviator Showdown', 'aviator', 'Cash out before the crash. The highest cash-out wins.'],
    'dice-duel': ['Dice Duel', 'dice', 'Everyone rolls. The best roll wins.'], 'mines-race': ['Mines Race', 'mines', 'Open tiles and cash out. 25 tiles hide 5 mines. Most safe tiles wins.'],
    'plinko-duel': ['Plinko Duel', 'plinko', 'Drop your ball. The best landing wins.'], 
    'blackjack-duel': ['Blackjack Duel', 'blackjack', '3 players. Hit or stand. Closest to 30 without going over wins.'], 'memory-duel': ['Memory Duel', 'memory', 'Repeat the growing pad sequence. Last player standing wins.'],
    'hilo-streak': ['Hi-Lo Streak', 'hilo', '5 rounds, one card each. Most round wins takes the pot.'],
    'color-pool': ['Color Pool', 'color', '2 players pick different colours. The draw is between those two.'], 'tap-tournament': ['Tap Tournament', 'tour', 'Knockout bracket of 6-second tap duels. The champion takes the pot.'],
    'last-man-standing': ['Last Man Standing', 'lms', 'Stay on the falling tiles. Last one standing wins.'] };
  var key = location.pathname.split('/').pop().replace('.html', ''), g = G[key];
  if (!g) return;
  var rules = g[2] || 'Read the on-screen guide, then play your round.', stake = 10, size = 2, two = g[1] === 'coin' || g[1] === 'rps' || g[1] === 'dice' || g[1] === 'hilo' || g[1] === 'color';
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;overflow:auto;padding:16px;background:#09090c;color:#f6f1e4;font:500 15px/1.6 system-ui;text-align:center';
  document.body.appendChild(box);
  function el(tag, text, fn, on) {
    var e = document.createElement(tag); e.textContent = text || '';
    if (fn) { e.type = 'button'; e.onclick = fn; e.style.cssText = 'font:700 14px system-ui;padding:11px 20px;border-radius:12px;cursor:pointer;color:#f6f1e4;background:' + (on === 'main' ? '#d9ab3f;color:#141005' : '#17161c') + ';border:1px solid ' + (on ? '#d9ab3f' : '#ffffff22'); }
    return e;
  }
  function row(card, label, list, cur, set) {
    card.appendChild(el('div', label)); var r = el('div'); r.style.cssText = 'display:flex;gap:8px;justify-content:center;margin:6px 0 14px';
    list.forEach(function (v) { r.appendChild(el('button', String(v), function () { set(v); settings(); }, v === cur)); }); card.appendChild(r);
  }
  function page(title) {
    box.textContent = ''; var c = el('div'); c.style.cssText = 'margin:auto;width:min(440px,100%);padding:26px 20px;border:1px solid #ffffff1c;border-radius:22px;background:#121117';
    var h = el('h2', title); h.style.cssText = 'margin:0 0 14px;font-size:28px;line-height:1.15;color:#f6f1e4'; c.appendChild(h); box.appendChild(c); return c;
  }
  var mode = 'Demo';
  function demoStake(c) {
    var q = '.preset-btn,.stake-btn,.stake-chip,.bet-pill,button[id^="stake-"],button[id^="oxS"]' + (key === 'blackjack-duel' || key === 'memory-duel' ? ',.chip-btn' : '');
    var list = Array.prototype.filter.call(document.querySelectorAll(q), function (b) { return !box.contains(b) && /\d/.test(b.textContent); });
    if (!list.length) { c.appendChild(el('p', 'Set your demo stake inside the game.')); return; }
    c.appendChild(el('div', 'Demo stake')); var r = el('div'); r.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:6px 0 14px';
    list.forEach(function (b) { r.appendChild(el('button', b.textContent.trim(), function () { b.click(); picked = b; settings(); }, b === picked)); }); c.appendChild(r);
  }
  var picked;
  function intro() {
    var c = page(g[0]), p = el('p', rules); p.style.margin = '0 0 22px'; c.appendChild(p);
    c.appendChild(el('button', 'Game settings', settings, 'main'));
  }
  function settings() {
    var c = page('Game settings');
    if (g[1]) row(c, 'Mode', ['Demo', 'Live XLM'], mode, function (v) { mode = v; if (g[1] === 'blackjack') size = 3; });
    if (mode === 'Demo') { demoStake(c); }
    else { row(c, 'Stake (XLM)', [10, 50, 100], stake, function (v) { stake = v; }); row(c, 'Players', two ? [2] : g[1] === 'blackjack' ? [3] : g[1] === 'tour' ? [2, 4] : [2, 3, 4, 5], size, function (v) { size = v; }); }
    c.appendChild(el('button', mode === 'Demo' ? 'Start game' : 'Go to live lobby', function () {
      if (mode === 'Demo') box.remove(); else location.href = 'play.html?game=' + g[1] + '&stake=' + stake + '&size=' + size;
    }, 'main'));
    var back = el('div'); back.style.marginTop = '10px'; back.appendChild(el('button', 'How to play', intro)); c.appendChild(back);
  }
  intro();
  window.addEventListener('load', function () { setTimeout(function () { if (box.isConnected) document.body.appendChild(box); }, 300); });
})();
