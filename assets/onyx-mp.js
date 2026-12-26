/* OnyxCapital live multiplayer client (paper money). Talks to server/game-server.js.
 *   OnyxMP.configured()                       -> true when ONYX_GAMES_SERVER is set
 *   OnyxMP.find({game,stake,size,scoreCap,onQueue}) -> Promise<match>   (rejects if the server is unreachable)
 *   OnyxMP.report(matchId, score)             -> Promise<settled>       (server picks the highest score)
 *   OnyxMP.presence(fn)                       -> fn({online, byGame, queued}) every few seconds
 *   OnyxMP.rng(seed)                          -> deterministic 0..1 generator, same on every client
 * The client never decides a payout: it only credits what the server's 'settled' message says. */
(function (w) {
  'use strict';
  if (w.OnyxMP) return;
  function cfgUrl() { var x = w; for (var i = 0; i < 6; i++) { try { if (x.ONYX_GAMES_SERVER) return x.ONYX_GAMES_SERVER; } catch (e) {} if (x.parent === x) break; x = x.parent; } return ''; }
  function host() { var x = w; for (var i = 0; i < 6; i++) { try { if (x.OnyxHost) return x.OnyxHost; } catch (e) {} if (x.parent === x) break; x = x.parent; } return null; }
  function identity() {
    var name = 'Player', h = host();
    try { var u = h && h.user && h.user(); if (u && u.username) name = u.username; } catch (e) {}
    return name;
  }
  async function token() {
    if (w.__ONYX_TEST_TOKEN) return w.__ONYX_TEST_TOKEN; // used by automated tests only; the server ignores it unless started in test mode
    try { var x = w; for (var i = 0; i < 6; i++) { if (x.__onyxSb) { var s = await x.__onyxSb.auth.getSession(); return s && s.data && s.data.session ? s.data.session.access_token : null; } if (x.parent === x) break; x = x.parent; } } catch (e) {}
    return null;
  }
  function pid() { try { var k = localStorage.getItem('oc_pid'); if (!k) { k = 'p' + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('oc_pid', k); } return k; } catch (e) { return null; } }
  var duelFns = [], walletInfo = { enabled: false }, feedFns = [], boardFns = [], claimFns = [], resumeFns = [], tboardFns = [], lastBoard = null, ws = null, ready = null, me = null, pend = {}, presFns = [], queueFn = null, matchRes = null, matchRej = null, settledWaiters = {}, lastPresence = null;
  function connect() {
    if (ready) return ready;
    ready = new Promise(async function (resolve, reject) {
      var url = cfgUrl(); if (!url) { ready = null; return reject(new Error('not configured')); }
      var tok = await token(), sock;
      try { sock = new WebSocket(url); } catch (e) { ready = null; return reject(e); }
      var to = setTimeout(function () { try { sock.close(); } catch (e) {} ready = null; reject(new Error('timeout')); }, 5000);
      sock.onopen = function () { sock.send(JSON.stringify({ type: 'hello', name: identity(), token: tok, pid: pid() })); };
      sock.onmessage = function (ev) {
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.type === 'welcome') { clearTimeout(to); ws = sock; me = { id: m.id, name: m.name, verified: m.verified, feePct: m.feePct }; walletInfo = m.wallet || { enabled: false }; resolve(me); }
        else if (m.type === 'presence') { lastPresence = m; presFns.forEach(function (f) { try { f(m); } catch (e) {} }); }
        else if (m.type === 'feed') { feedFns.forEach(function (f) { try { f(m); } catch (e) {} }); }
        else if (m.type === 'board') { lastBoard = m; boardFns.forEach(function (f) { try { f(m); } catch (e) {} }); }
        else if (m.type && m.type.indexOf('duel_') === 0) { duelFns.forEach(function (f) { try { f(m); } catch (e) {} }); }
        else if (m.type === 'tboard') { tboardFns.forEach(function (f) { try { f(m); } catch (e) {} }); }
        else if (m.type === 'resume') { resumeFns.forEach(function (f) { try { f(m); } catch (e) {} }); }
        else if (m.type === 'claims') { claimFns.forEach(function (f) { try { f(m.items || []); } catch (e) {} }); }
        else if (m.type === 'queue') { if (queueFn) queueFn(m.have, m.size, m.fillIn); }
        else if (m.type === 'match') { if (matchRes) { var r = matchRes; matchRes = matchRej = null; r(m); } }
        else if (m.type === 'settled') { var f = settledWaiters[m.id]; if (f) { delete settledWaiters[m.id]; f(m); } }
        else if (m.type === 'error') { if (matchRej) { var j = matchRej; matchRes = matchRej = null; j(new Error(m.message || m.code)); } }
      };
      sock.onclose = function () { ws = null; ready = null; if (matchRej) { var j = matchRej; matchRes = matchRej = null; j(new Error('disconnected')); } };
      sock.onerror = function () { clearTimeout(to); if (!ws) { ready = null; reject(new Error('unreachable')); } };
    });
    return ready;
  }
  function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }
  w.OnyxMP = {
    configured: function () { return !!cfgUrl(); },
    wallet: function () { return walletInfo; },
    duelOn: function (fn) { duelFns.push(fn); },
    duelSend: function (o) { send(o); },
    /* Server-held wallet: tell the server our browser balance. Losses are accepted, gains are capped per hour; whatever the
     * server does not accept stays in the browser as unverified surplus (nothing is taken away from the player). */
    syncWallet: async function (balance) {
      var tok = await token(), url = cfgUrl(); if (!tok || !url) return null;
      var base = url.replace(/^ws/, 'http').replace(/\/ws\/?$/, '');
      async function post(path) { var r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ balance: balance }) }); var j = {}; try { j = await r.json(); } catch (e) {} j.status = r.status; return j; }
      try { var r = await post('/wallet/sync'); if (r.status === 409) r = await post('/wallet/link'); return r.status === 200 ? r : null; } catch (e) { return null; }
    },
    me: function () { return me; },
    connect: connect,
    find: async function (o) {
      await connect();
      return new Promise(function (res, rej) {
        queueFn = o.onQueue || null; matchRes = function (m) { queueFn = null; res(m); }; matchRej = function (e) { queueFn = null; rej(e); };
        send({ type: 'queue', game: o.game, stake: o.stake, size: o.size, scoreCap: o.scoreCap, duration: o.duration });
      });
    },
    join: function (game) { connect().then(function () { send({ type: 'join', game: game }); }).catch(function () {}); },
    feed: function (game, net) { send({ type: 'feed', game: game, net: net }); },
    onFeed: function (fn) { feedFns.push(fn); },
    onBoard: function (fn) { boardFns.push(fn); if (lastBoard) fn(lastBoard); },
    score: function (matchId, score) { send({ type: 'score', matchId: matchId, score: score }); },
    ack: function (matchId) { send({ type: 'ack', matchId: matchId }); },
    onTable: function (fn) { tboardFns.push(fn); },
    onClaims: function (fn) { claimFns.push(fn); },
    onResume: function (fn) { resumeFns.push(fn); },
    settledOnce: function (matchId, ms) { return new Promise(function (res, rej) { settledWaiters[matchId] = res; setTimeout(function () { if (settledWaiters[matchId]) { delete settledWaiters[matchId]; rej(new Error('no settlement')); } }, ms || 30000); }); },
    cancel: function () { send({ type: 'leave' }); matchRes = matchRej = null; queueFn = null; },
    report: function (matchId, score) {
      return new Promise(function (res, rej) {
        settledWaiters[matchId] = res; send({ type: 'result', matchId: matchId, score: score });
        setTimeout(function () { if (settledWaiters[matchId]) { delete settledWaiters[matchId]; rej(new Error('no settlement')); } }, 70000);
      });
    },
    presence: function (fn) { presFns.push(fn); if (lastPresence) fn(lastPresence); connect().catch(function () {}); },
    rng: function (seed) { var h = 1779033703 ^ String(seed).length; for (var i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; } var a = h >>> 0;
      return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  };
})(window);
