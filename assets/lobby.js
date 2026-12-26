// Lobby for the testnet game pages: public room list and private codes
(function () {
  var API = 'http://localhost:8090';
  var page = location.pathname.indexOf('tap') > -1 ? 'tap' : location.pathname.indexOf('vault') > -1 ? 'vault' : 'quick';
  var NAMES = { vault: 'Vault Run', tap: 'Tap Duel', coin: 'Coin Flip', dice: 'Dice Duel', rps: 'Rock Paper Scissors', number: 'Number Guess', limbo: 'Limbo', plinko: 'Plinko', spin: 'Spin Battle', reaction: 'Reaction Duel' };
  var game = function () { return page === 'quick' ? $('game').value : page; };
  var css = document.createElement('style');
  css.textContent = 'body{background:radial-gradient(900px 500px at 50% -10%,#2a2210,#0b0b0e 70%) fixed}main{max-width:460px}h2{margin:8px 0;font:800 26px system-ui;color:#f6e4a6;text-align:center}p{color:#a9a69c;text-align:center;margin:0}'
    + 'select,input,button{border-color:#3a3320;border-radius:14px;background:#141419}button{cursor:pointer;font-weight:700}.go{background:linear-gradient(180deg,#f8d774,#c9962c)}'
    + '.card{display:grid;gap:10px;padding:16px;border:1px solid #3a3320;border-radius:18px;background:#101014;box-shadow:0 18px 40px #0008}.card h3{margin:0;font-size:12px;letter-spacing:2px;color:#d9ab3f}'
    + '.item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px;border-radius:14px;background:#181820}.item small{display:block;color:#8f8c84}';
  document.head.appendChild(css);
  function card(title, before) {
    var c = document.createElement('div'); c.className = 'card'; c.innerHTML = '<h3></h3>'; c.firstChild.textContent = title;
    before.parentNode.insertBefore(c, before); return c;
  }
  function el(tag, text) { var e = document.createElement(tag); e.textContent = text || ''; return e; }

  var make = card('CREATE A ROOM', $('stake')), vis = el('select'), code = el('div');
  [['public', 'Public: listed for anyone to join'], ['private', 'Private: share a code']].forEach(function (o) { var x = el('option', o[1]); x.value = o[0]; vis.appendChild(x); });
  [$('stake'), $('size'), vis, $('open'), code].forEach(function (n) { make.appendChild(n); });
  var lobby = card('OPEN ROOMS', $('msg')), list = el('div'); list.style.cssText = 'display:grid;gap:8px'; lobby.appendChild(list);
  var priv = card('HAVE A CODE?', $('msg')), box = el('input'), use = el('button', 'Join private room');
  box.placeholder = 'Enter code'; priv.appendChild(box); priv.appendChild(use);
  $('room').style.display = $('join').style.display = 'none';

  var last = { stake: '10', size: '2' }, invite = '', winner = '', again, leave, end;

  function showEnd() {
    if (end) end.remove();
    end = el('div'); end.className = 'card';
    again = el('button', invite ? 'Join rematch' : 'Play again'); again.className = 'go';
    leave = el('button', 'Leave');
    if (!invite && winner && winner !== me) { again.disabled = true; again.textContent = 'Waiting for the winner to start a rematch'; }
    end.appendChild(again); end.appendChild(leave);
    $('msg').parentNode.insertBefore(end, $('msg').nextSibling.nextSibling);
    again.onclick = function () {
      if (invite) { box.value = invite; invite = ''; end.remove(); use.onclick(); return; }
      var old = ws, x = Number(last.stake);
      if (!confirm('Deposit ' + x + ' testnet XLM for a rematch?')) return;
      run(function () {
        say('Depositing…');
        return W.open(me, x, Number(last.size)).then(function (r) {
          $('room').value = r.id; balance();
          return post(r.id, game(), false).then(function (a) {
            if (old.readyState === 1) old.send(JSON.stringify({ t: 'rematch', code: a.code }));
            code.textContent = 'Rematch code: ' + a.code; end.remove(); enter(r.id);
          });
        });
      });
    };
    leave.onclick = function () {
      end.remove(); invite = ''; if (ws) { ws.onclose = null; ws.close(); }
      joined = false; $('players').textContent = ''; code.textContent = ''; say('You left the room.');
    };
  }
  function post(id, g, open) {
    return fetch(API + '/rooms', { method: 'POST', body: JSON.stringify({ id: id, game: g, open: open }) }).then(function (a) { return a.json(); });
  }
  var plainEnter = enter;
  enter = function (id) {
    if (end) end.remove();
    invite = ''; winner = ''; plainEnter(id);
    ws.addEventListener('message', function (ev) {
      var m = JSON.parse(ev.data);
      if (m.t === 'paid' || m.t === 'draw') { joined = false; winner = m.winner || ''; showEnd(); }
      if (m.t === 'rematch') { invite = m.code; showEnd(); }
    });
  };

  function join(r) {
    if (page === 'quick') { if (r.game === 'tap' || r.game === 'vault') return say('That code is for ' + NAMES[r.game]); $('game').value = r.game; setGame(); }
    else if (r.game !== page) return say('That code is for ' + (NAMES[r.game] || 'another game'));
    if (!me) return say('Connect your wallet first');
    if (!confirm('Join ' + NAMES[r.game] + ' and deposit ' + r.stake + ' testnet XLM?')) return;
    last = { stake: String(r.stake), size: String(r.size) };
    run(function () { say('Depositing…'); return W.join(me, r.id).then(function () { $('room').value = r.id; balance(); enter(r.id); }); });
  }
  $('open').onclick = function () {
    var x = Number($('stake').value), open = vis.value === 'public', g = game();
    if (!confirm('Deposit ' + x + ' testnet XLM?')) return;
    last = { stake: String(x), size: $('size').value };
    run(function () {
      say('Depositing…');
      return W.open(me, x, Number($('size').value)).then(function (r) {
        $('room').value = r.id; balance(); enter(r.id);
        return post(r.id, g, open)
          .then(function (a) { code.textContent = open ? 'Your room is listed.' : 'Private code: ' + a.code; });
      });
    });
  };
  use.onclick = function () {
    fetch(API + '/code?c=' + encodeURIComponent(box.value.trim())).then(function (a) { return a.json(); })
      .then(function (r) { if (r.error) say(r.error); else join(r); }).catch(function () { say('Game server is not reachable'); });
  };
  function refresh() {
    fetch(API + '/rooms').then(function (a) { return a.json(); }).then(function (rooms) {
      list.textContent = rooms.length ? '' : 'No open rooms yet.';
      rooms.forEach(function (r) {
        var row = el('div'), t = el('div', NAMES[r.game] || r.game), b = el('button', 'Join');
        row.className = 'item'; b.className = 'go';
        t.appendChild(el('small', r.stake + ' XLM · ' + r.joined + '/' + r.size + ' players'));
        b.onclick = function () { join(r); };
        row.appendChild(t); row.appendChild(b); list.appendChild(row);
      });
    }).catch(function () { list.textContent = 'Game server is not reachable.'; });
  }
  refresh(); setInterval(refresh, 5000);
})();
