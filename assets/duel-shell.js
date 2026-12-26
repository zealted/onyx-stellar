/* Onyx DuelShell: the Last Man Standing flow as a reusable piece.
 *   lobby card (title, ? rules, wallet, DEMO/LIVE, balance, stake chips, "Winner takes", FIND PLAYERS)
 *   -> "finding players" screen -> your game starts via cfg.onStart(ctx)
 *   rules modal (auto-opens on first visit), info/confirm modal, end-of-match modal.
 * Usage:
 *   const shell = DuelShell.create({ id:'plinko', title:'PLINKO DUEL', subtitle:'6-PLAYER PEG PYRAMID',
 *     players:6, rules:[{h:'Pot',t:'...'}], names:[...], onStart(ctx){ ... } });
 *   shell.showLobby();  shell.pay(amount);  shell.outcome({...});
 */
(function (w) {
  'use strict';
  const CSS = `
  .ds-back{position:fixed;inset:0;z-index:9000;display:none;align-items:center;justify-content:center;padding:14px;backdrop-filter:blur(10px);background:radial-gradient(120% 90% at 50% 0%,rgb(var(--oc-accent-lo-rgb)/.55),rgba(14,14,18,.92))}
  .ds-back.on{display:flex}
  .ds-card{background:linear-gradient(160deg,rgb(var(--oc-accent-bg-rgb)/.98),rgb(var(--oc-bg-rgb)/.99));border:2px solid var(--oc-accent);border-radius:18px;padding:18px 18px 16px;max-width:400px;width:100%;max-height:96vh;overflow-y:auto;box-shadow:0 0 45px rgb(var(--oc-accent-rgb)/.4);color:var(--oc-text);font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  .ds-head{display:flex;align-items:center;gap:8px;margin-bottom:12px}
  .ds-title{font-weight:900;font-size:17px;letter-spacing:.5px;color:var(--oc-text);line-height:1.1}
  .ds-sub{font-size:10px;letter-spacing:2px;color:var(--oc-accent);font-weight:800}
  .ds-sp{flex:1}
  .ds-ibtn,.ds-wbtn{border:1px solid rgb(var(--oc-accent-rgb)/.55);background:rgb(var(--oc-bg-3-rgb)/.8);color:var(--oc-accent-hi);border-radius:999px;font-weight:800;font-size:11px;cursor:pointer;font-family:inherit}
  .ds-ibtn{width:30px;height:30px}.ds-wbtn{padding:7px 12px;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ds-wbtn.on{border-color:var(--oc-up);color:var(--oc-up-hi)}
  .ds-seg{display:grid;grid-template-columns:1fr 1fr;background:rgb(var(--oc-bg-2-rgb)/.9);border:1px solid rgb(var(--oc-accent-rgb)/.35);border-radius:12px;padding:3px;margin-bottom:12px}
  .ds-seg button{padding:8px 0;border:0;background:transparent;color:var(--oc-accent);font-weight:800;font-size:12px;letter-spacing:1px;cursor:pointer;border-radius:9px;font-family:inherit}
  .ds-seg button.on{background:linear-gradient(135deg,var(--oc-accent),var(--oc-accent));color:var(--oc-on-accent)}
  .ds-seg.live button.on{background:linear-gradient(135deg,var(--oc-violet),var(--oc-violet));color:var(--oc-on-solid)}
  .ds-bal{text-align:center;margin:4px 0 12px}.ds-bal b{display:block;font-size:30px;color:var(--oc-text);font-weight:900}
  .ds-bal span{font-size:11px;letter-spacing:1.5px;color:var(--oc-accent);text-transform:uppercase}
  .ds-lbl{font-size:9.5px;letter-spacing:2px;color:var(--oc-accent);margin-bottom:6px;font-weight:800}
  .ds-chips{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}
  .ds-chip{padding:11px 0;border-radius:12px;border:1px solid rgb(var(--oc-accent-rgb)/.4);background:rgb(var(--oc-bg-3-rgb)/.8);color:var(--oc-text);font-weight:900;font-size:15px;cursor:pointer;font-family:inherit}
  .ds-chip.on{border-color:var(--oc-violet);background:rgb(var(--oc-bg-4-rgb)/.9);box-shadow:0 0 14px rgb(var(--oc-violet-rgb)/.4);color:var(--oc-violet)}
  .ds-win{display:flex;justify-content:space-between;align-items:center;background:rgb(var(--oc-bg-2-rgb)/.9);border:1px solid rgb(var(--oc-accent-rgb)/.25);border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:13px;color:var(--oc-text)}
  .ds-win small{display:block;color:var(--oc-accent);font-size:10.5px}.ds-win b{font-size:16px;color:var(--oc-up);font-weight:900}
  .ds-go{width:100%;padding:14px 0;border:0;border-radius:14px;background:linear-gradient(135deg,var(--oc-violet),var(--oc-violet));color:var(--oc-on-solid);font-weight:900;font-size:14px;letter-spacing:1.5px;cursor:pointer;box-shadow:0 0 22px rgb(var(--oc-violet-rgb)/.4);font-family:inherit}
  .ds-go.off{opacity:.5}
  .ds-link{display:block;margin:10px auto 0;background:none;border:0;color:var(--oc-accent);font-size:13px;text-decoration:underline;cursor:pointer;font-family:inherit}
  .ds-note{margin-top:10px;text-align:center;font-size:12px;color:var(--oc-accent);line-height:1.35}
  .ds-finding{display:none;text-align:center;padding:22px 0 14px}
  .ds-finding .ring{width:74px;height:74px;margin:0 auto 16px;border-radius:50%;border:3px solid rgb(var(--oc-accent-rgb)/.2);border-top-color:var(--oc-violet);animation:dsspin 1s linear infinite}
  @keyframes dsspin{to{transform:rotate(360deg)}}
  .ds-finding .t{font-size:13px;letter-spacing:2px;color:var(--oc-accent-hi);font-weight:800}
  .ds-finding .names{margin-top:10px;font-size:12px;color:var(--oc-accent);min-height:34px;line-height:1.5}
  .ds-card.busy .ds-main{display:none}.ds-card.busy .ds-finding{display:block}
  .ds-mt{font-size:16px;font-weight:900;color:var(--oc-accent);letter-spacing:.05em}
  .ds-mh{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
  .ds-x{width:32px;height:32px;border-radius:999px;border:1px solid rgb(var(--oc-accent-rgb)/.5);background:rgb(var(--oc-bg-3-rgb)/.8);color:var(--oc-accent-hi);font-weight:800;cursor:pointer;font-family:inherit}
  .ds-rules{list-style:disc;padding-left:18px;display:flex;flex-direction:column;gap:9px;font-size:13px;line-height:1.45;color:var(--oc-text);margin:0}
  .ds-rules strong{color:var(--oc-accent)}
  .ds-btn{padding:11px 18px;border:0;border-radius:12px;background:linear-gradient(135deg,var(--oc-accent),var(--oc-accent));color:var(--oc-on-accent);font-weight:900;font-size:13px;letter-spacing:1px;cursor:pointer;font-family:inherit}
  .ds-btn.violet{background:linear-gradient(135deg,var(--oc-violet),var(--oc-violet));color:var(--oc-on-solid)}
  .ds-btn.block{width:100%;margin-top:8px}
  .ds-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;background:rgb(var(--oc-bg-rgb)/.88);border:1px solid rgb(var(--oc-accent-rgb)/.35);border-radius:12px;padding:10px 8px;margin:14px 0 16px;text-align:center}
  .ds-stats .k{font-size:9.5px;letter-spacing:1.5px;color:var(--oc-accent);font-weight:800}.ds-stats .v{font-size:18px;font-weight:900;margin-top:2px}
  .ds-info p{margin:0 0 10px;font-size:13px;line-height:1.45;color:var(--oc-text)}
  .hidden-ds{display:none!important}
  `;
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  function create(cfg) {
    cfg = Object.assign({
      id: 'game', title: 'GAME', subtitle: '', players: 6, feePct: 5, demoStakes: [1, 5, 10], liveStakes: [0.05, 0.1, 0.5],
      rules: [], names: ['Nova', 'Kira', 'ZedPlays', 'Mara', 'Orion', 'Lex', 'Tunde', 'Ada', 'Chidi', 'Bolu'], storageKey: 'onyx_bal', escrow: '', server: '',
      chain: { hex: '0x40da', name: '0G Galileo Testnet', symbol: '0G', rpc: ['https://evmrpc-testnet.0g.ai'], explorer: 'https://chainscan-galileo.0g.ai' },
      demoNote: 'Demo uses free test coins. They have no cash value.', onStart: function () {},
    }, cfg);
    if (!document.getElementById('ds-css')) { const s = h('style'); s.id = 'ds-css'; s.textContent = CSS; document.head.append(s); }

    let mode = 'demo', stake = cfg.demoStakes[0], demoBal = Number(LS.get(cfg.storageKey, 100)); if (!Number.isFinite(demoBal)) demoBal = 100;
    let wallet = null, walletFull = null, liveBal = null, chainHex = null, busy = false, yes = null;
    let lastMp = null; const LIVE_OK = () => !!cfg.escrow && !!cfg.server;
    const net = (s) => Number((s * cfg.players * (1 - cfg.feePct / 100)).toFixed(4));

    /* ---------- DOM: lobby ---------- */
    const lobby = h('div', 'ds-back'), card = h('div', 'ds-card'), main = h('div', 'ds-main');
    const head = h('div', 'ds-head'), tt = h('div'); tt.append(h('div', 'ds-title', cfg.title), h('div', 'ds-sub', cfg.subtitle));
    const bRules = h('button', 'ds-ibtn', '?'); bRules.setAttribute('aria-label', 'Rules');
    const bWallet = h('button', 'ds-wbtn', 'Connect wallet');
    head.append(tt, h('div', 'ds-sp'), bRules, bWallet);
    const seg = h('div', 'ds-seg'), sDemo = h('button', 'on', 'DEMO'), sLive = h('button', '', 'LIVE'); sLive.setAttribute('data-m', 'live'); seg.append(sDemo, sLive);
    const bal = h('div', 'ds-bal'), balB = h('b', '', '100.00'), balS = h('span', '', 'test coins'); bal.append(balB, balS);
    const chips = h('div', 'ds-chips');
    const win = h('div', 'ds-win'), winL = h('div'), winSm = h('small'), winB = h('b', '', '0'); winL.append(document.createTextNode('Winner takes'), winSm); win.append(winL, winB);
    const go = h('button', 'ds-go', 'FIND PLAYERS'), topup = h('button', 'ds-link', 'Get 100 free test coins'), note = h('div', 'ds-note');
    main.append(head, seg, bal, h('div', 'ds-lbl', 'STAKE'), chips, win, go, topup, note);
    const finding = h('div', 'ds-finding'), ring = h('div', 'ring'), ft = h('div', 't'), fn = h('div', 'names'); finding.append(ring, ft, fn);
    card.append(main, finding); lobby.append(card); document.body.append(lobby);

    /* ---------- DOM: rules / info / outcome ---------- */
    const rulesB = h('div', 'ds-back'), rc = h('div', 'ds-card'); const rh = h('div', 'ds-mh'), rx = h('button', 'ds-x', '✕'); rh.append(h('div', 'ds-mt', 'HOW IT WORKS'), rx);
    const ul = h('ul', 'ds-rules'); cfg.rules.forEach(r => { const li = h('li'); const s = h('strong', '', r.h + ': '); li.append(s, document.createTextNode(r.t)); ul.append(li); });
    const rOk = h('button', 'ds-btn block', 'GOT IT'); rOk.style.marginTop = '16px'; rc.append(rh, ul, rOk); rulesB.append(rc); document.body.append(rulesB);

    const infoB = h('div', 'ds-back'), ic = h('div', 'ds-card ds-info'); ic.style.textAlign = 'center';
    const iT = h('div'); iT.style.cssText = 'font-size:18px;font-weight:900;color:var(--oc-text);margin-bottom:10px'; const iBody = h('div');
    const iRow = h('div'); iRow.style.cssText = 'display:flex;gap:8px;justify-content:center;margin-top:6px'; const iNo = h('button', 'ds-btn', 'CANCEL'), iOk = h('button', 'ds-btn violet', 'OK'); iRow.append(iNo, iOk); ic.append(iT, iBody, iRow); infoB.append(ic); document.body.append(infoB);

    const outB = h('div', 'ds-back'), oc = h('div', 'ds-card'); oc.style.textAlign = 'center';
    const oTag = h('div'); oTag.style.cssText = 'font-size:11px;font-weight:800;color:var(--oc-accent);letter-spacing:.08em';
    const oTitle = h('div'); oTitle.style.cssText = 'font-size:22px;font-weight:900;margin:6px 0';
    const oDesc = h('p'); oDesc.style.cssText = 'font-size:13px;color:var(--oc-text);line-height:1.45;margin:0';
    const oStats = h('div', 'ds-stats'), oAgain = h('button', 'ds-btn violet block', '⚡ PLAY AGAIN'), oLobby = h('button', 'ds-btn block', 'LOBBY');
    oc.append(oTag, oTitle, oDesc, oStats, oAgain, oLobby); outB.append(oc); document.body.append(outB);

    /* ---------- helpers ---------- */
    function info(title, lines, btn, onYes) {
      iT.textContent = title; iBody.replaceChildren(); lines.forEach(t => iBody.append(h('p', '', t)));
      iOk.textContent = btn || 'OK'; yes = onYes || null; iNo.classList.toggle('hidden-ds', !onYes); infoB.classList.add('on');
    }
    iOk.onclick = () => { infoB.classList.remove('on'); const f = yes; yes = null; if (f) f(); };
    iNo.onclick = () => { infoB.classList.remove('on'); yes = null; };
    const openRules = () => rulesB.classList.add('on'); const closeRules = () => { rulesB.classList.remove('on'); };
    rx.onclick = rOk.onclick = closeRules; bRules.onclick = openRules;

    /* ---------- wallet (same logic as Last Man Standing) ---------- */
    function provider() {
      if (w.ethereum) return w.ethereum;
      try { if (w.parent && w.parent.ethereum) return w.parent.ethereum; } catch (e) {}
      try { if (w.top && w.top.ethereum) return w.top.ethereum; } catch (e) {}
      return null;
    }
    const shortAddr = (a) => { try { const n = w.top.OnyxIdentity && w.top.OnyxIdentity.nameFor(a); if (n) return n; } catch (e) {} return a.slice(0, 6) + '…' + a.slice(-4); };
    async function refreshBalance() {
      const eth = provider(); liveBal = null; if (!eth || !walletFull) return;
      try { chainHex = await eth.request({ method: 'eth_chainId' }); if (chainHex !== cfg.chain.hex) return;
        const wei = BigInt(await eth.request({ method: 'eth_getBalance', params: [walletFull, 'latest'] })); liveBal = Number(wei / 10n ** 14n) / 1e4; } catch (e) { liveBal = null; }
    }
    async function ensureChain(eth) {
      try { await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: cfg.chain.hex }] }); }
      catch (e) { if (e && (e.code === 4902 || e.code === -32603)) await eth.request({ method: 'wallet_addEthereumChain', params: [{ chainId: cfg.chain.hex, chainName: cfg.chain.name, nativeCurrency: { name: cfg.chain.symbol, symbol: cfg.chain.symbol, decimals: 18 }, rpcUrls: cfg.chain.rpc, blockExplorerUrls: [cfg.chain.explorer] }] }); else throw e; }
    }
    async function setAccount(a) { walletFull = a || null; wallet = a ? shortAddr(a) : null; await refreshBalance(); render(); if (api.onChange) api.onChange(); }
    async function connect() {
      const eth = provider(); if (!eth) return info('No wallet found', ['Install MetaMask (or another browser wallet), then reload this page and tap Connect wallet again.']);
      try { const a = await eth.request({ method: 'eth_requestAccounts' }); await ensureChain(eth); await setAccount(a && a[0]); }
      catch (e) { if (e && e.code === 4001) return; info('Could not connect', [(e && e.message) || 'The wallet request failed.']); }
    }
    (function wire() { const eth = provider(); if (!eth) return;
      try { eth.request({ method: 'eth_accounts' }).then(a => { if (a && a[0]) setAccount(a[0]); }).catch(() => {}); } catch (e) {}
      if (eth.on) { eth.on('accountsChanged', a => setAccount(a && a[0])); eth.on('chainChanged', () => refreshBalance().then(render)); } })();
    bWallet.onclick = () => { if (!wallet) connect(); };

    /* ---------- lobby render + flow ---------- */
    function render() {
      const live = mode === 'live', stakes = live ? cfg.liveStakes : cfg.demoStakes;
      if (!stakes.includes(stake)) stake = stakes[0];
      seg.classList.toggle('live', live); sDemo.classList.toggle('on', !live); sLive.classList.toggle('on', live);
      balS.textContent = live ? 'wallet balance, ' + cfg.chain.symbol : 'test coins';
      balB.textContent = live ? (liveBal === null ? '0.0000' : liveBal.toFixed(4)) : demoBal.toFixed(2);
      bWallet.textContent = wallet || 'Connect wallet'; bWallet.classList.toggle('on', !!wallet);
      chips.replaceChildren(); stakes.forEach(v => { const c = h('button', 'ds-chip' + (v === stake ? ' on' : ''), String(v)); c.onclick = () => { stake = v; render(); }; chips.append(c); });
      winSm.textContent = `${cfg.players} stakes in the pot, after the ${cfg.feePct}% fee`; winB.textContent = net(stake).toFixed(live ? 3 : 2);
      go.textContent = live ? (wallet ? (LIVE_OK() ? 'FIND MATCH' : 'LIVE BETS OPEN SOON') : 'CONNECT WALLET') : 'FIND PLAYERS';
      go.classList.toggle('off', live && !!wallet && !LIVE_OK()); topup.style.display = live ? 'none' : 'block';
      note.textContent = live
        ? (!wallet ? 'Connect your wallet to see your ' + cfg.chain.symbol + ' balance.' : (chainHex && chainHex !== cfg.chain.hex ? 'Switch your wallet to ' + cfg.chain.name + ' to see your ' + cfg.chain.symbol + ' balance.' : (LIVE_OK() ? '' : 'Live bets open once the escrow contract and game server are deployed.')))
        : cfg.demoNote;
      LS.set(cfg.storageKey, demoBal);
    }
    sDemo.onclick = () => { mode = 'demo'; render(); };
    sLive.onclick = () => { mode = 'live'; render(); if (!LIVE_OK()) info('Live mode', ['Live mode uses your real wallet. Connect it with the button at the top to see your balance.', 'Live bets open once the escrow contract and game server are deployed. Until then, play Demo.']); };
    topup.onclick = () => { demoBal = 100; render(); if (api.onChange) api.onChange(); };

    function findPlayers() {
      if (busy) return;
      if (mode === 'live') {
        if (!wallet) return connect();
        if (!LIVE_OK()) return info('Live betting is paused', ['Real-money play is paused until OnyxCapital is licensed. Paper-money matches with real players are open now.']);
        return info('Live match', ['Live matchmaking is handled by the game server.']);
      }
      if (demoBal < stake) return info('Not enough test coins', ['Pick a smaller stake or get free test coins.']);
      if (w.OnyxMP && w.OnyxMP.configured() && !findPlayers._local) {
        busy = true; outB.classList.remove('on'); lobby.classList.add('on'); card.classList.add('busy'); ft.textContent = 'LOOKING FOR REAL PLAYERS…'; fn.textContent = '';
        w.OnyxMP.find({ game: cfg.id, stake, size: cfg.players, scoreCap: cfg.scoreCap || 100000, onQueue: (have, size) => { ft.textContent = `FINDING PLAYERS… ${have}/${size}`; } })
          .then(mt => {
            if (mt.solo) throw new Error('solo');
            const me = w.OnyxMP.me(), others = mt.players.filter(p => p.id !== me.id).map(p => p.name);
            ft.textContent = 'ARENA READY'; fn.textContent = others.join('  ·  ');
            setTimeout(() => {
              demoBal = Number((demoBal - stake).toFixed(2)); render(); lobby.classList.remove('on'); busy = false;
              lastMp = { matchId: mt.id, seed: mt.seed, me: me.id, players: mt.players };
              cfg.onStart({ mode, stake, names: others, pot: mt.pot, net: mt.net, mp: lastMp });
            }, 600);
          })
          .catch(() => { busy = false; lobby.classList.remove('on'); findPlayers._local = true; findPlayers(); findPlayers._local = false; });
        return;
      }
      busy = true; outB.classList.remove('on'); lobby.classList.add('on'); card.classList.add('busy');
      const pool = cfg.names.slice().sort(() => Math.random() - 0.5).slice(0, cfg.players - 1);
      let n = 0; ft.textContent = `FINDING PLAYERS… 1/${cfg.players}`; fn.textContent = '';
      const tick = () => {
        if (n < cfg.players - 1) { n++; ft.textContent = `FINDING PLAYERS… ${n + 1}/${cfg.players}`; fn.textContent = pool.slice(0, n).join('  ·  '); setTimeout(tick, 380 + Math.random() * 420); }
        else { ft.textContent = 'ARENA READY'; setTimeout(() => {
          demoBal = Number((demoBal - stake).toFixed(2)); render(); lobby.classList.remove('on'); busy = false;
          lastMp = null; cfg.onStart({ mode, stake, names: pool, pot: stake * cfg.players, net: net(stake) }); }, 600); }
      };
      setTimeout(tick, 500);
    }
    go.onclick = () => { if (api.unlock) api.unlock(); findPlayers(); };

    const api = {
      cfg, net, info, openRules, showLobby() { busy = false; card.classList.remove('busy'); outB.classList.remove('on'); render(); lobby.classList.add('on'); },
      hideLobby() { lobby.classList.remove('on'); },
      balance() { return mode === 'live' ? (liveBal || 0) : demoBal; }, get stake() { return stake; }, get mode() { return mode; },
      report(score) {
        const mp = lastMp; if (!mp) return Promise.reject(new Error('no live match'));
        return w.OnyxMP.report(mp.matchId, score).then(st => { const mine = st.payouts[mp.me] || 0; if (mine) api.pay(mine); lastMp = null; return st; });
      },
      pay(x) { demoBal = Number((demoBal + x).toFixed(2)); render(); if (api.onChange) api.onChange(); },
      outcome(o) {
        oTag.textContent = o.tag || 'MATCH COMPLETE'; oTitle.textContent = o.title || ''; oTitle.style.color = o.color || '#f7d26e'; oDesc.textContent = o.desc || '';
        oStats.replaceChildren(); (o.stats || []).forEach(s => { const d = h('div'); const v = h('div', 'v', s.v); v.style.color = s.color || '#ffd870'; d.append(h('div', 'k', s.k), v); oStats.append(d); });
        oAgain.textContent = o.again || '⚡ PLAY AGAIN'; oAgain.onclick = () => { outB.classList.remove('on'); findPlayers(); };
        oLobby.onclick = () => { outB.classList.remove('on'); api.showLobby(); };
        outB.classList.add('on');
      },
      onChange: null, unlock: null,
    };
    if (!LS.get(cfg.id + '_rules_seen', false)) { LS.set(cfg.id + '_rules_seen', true); setTimeout(openRules, 400); }
    render();
    return api;
  }
  w.DuelShell = { create };
})(window);
