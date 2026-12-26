// Run from onyx-final:  node update.js
const fs = require('fs');
function edit(file, what, find, to) {
  if (!fs.existsSync(file)) return console.log('SKIPPED (no file):', file);
  const s = fs.readFileSync(file, 'utf8');
  const out = s.replace(find, to);
  if (out === s) return console.log('NOT CHANGED:', what);
  fs.writeFileSync(file, out);
  console.log('OK:', what);
}
const HUB = 'play-earn-hub.html';
for (const [id, img] of [['apex-arena', 'apex'], ['mines-race', 'mines']]) {
  edit(HUB, id + ' image', new RegExp(`id: '${id}',(?!\\s*image:)`), `id: '${id}', image: 'assets/${img}-banner.webp', fixedImage: true,`);
}
edit(HUB, 'Limbo removed from hub', /\{\s*id: 'limbo-duel',[\s\S]*?\},?[ \t]*\r?\n\s*/, '');
edit('index.html', 'Limbo removed from home', /\{ id: 'limbo-duel',\s*name: 'Limbo Duel' \},?[ \t]*\r?\n?/, '');
edit('index.html', 'home page images', /^(window\.__GAME_SHOTS = \{.*\};)(?!\r?\nwindow\.__GAME_SHOTS\[)/m,
  "$1\nwindow.__GAME_SHOTS['apex-arena'] = 'assets/apex-banner.webp'; window.__GAME_SHOTS['mines-race'] = 'assets/mines-banner.webp';");
edit('stellar-bets.html', 'Stellar banner', /<section class="hero">(?!\s*<img)/,
  '<section class="hero"><img src="assets/stellar-banner.webp" alt="Bet on a price. Settle it on Stellar." style="display:block;width:100%;max-width:1000px;margin:0 auto 20px;border-radius:16px">');
edit('games/play.html', 'Limbo removed from Arena', "limbo: 'Limbo', ", '');
edit('server/bank-server.js', 'Limbo removed from server', /(KINDS = \[[^\]]*?)'limbo', /, '$1');
if (fs.existsSync('games/limbo-duel.html')) {
  fs.mkdirSync('../removed-games', { recursive: true });
  fs.renameSync('games/limbo-duel.html', '../removed-games/limbo-duel.html');
  console.log('OK: limbo-duel.html moved to ..\\removed-games');
}
