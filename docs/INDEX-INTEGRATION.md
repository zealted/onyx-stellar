# How the main app opens Stellar

Copied from the full `index.html`.

```html
<button id="stellarBtn" class="mtab" style="display:flex;align-items:center;gap:5px;border:1px solid rgba(248,197,69,.45);color:#f8c545;">⭐ Stellar Bets</button>
```

```html
<div id="stellarOverlay" style="display:none;position:fixed;inset:0;z-index:205;background:var(--kb-070b14);">
        <iframe id="stellarFrame" title="Stellar Bets" style="width:100%;height:100%;border:none;background:var(--kb-070b14);" allow="publickey-credentials-get *; publickey-credentials-create *; clipboard-write"></iframe>
      </div>
```

```html
<script id="oxStellarJs">
(function(){
  var ov=document.getElementById('stellarOverlay'), fr=document.getElementById('stellarFrame');
  if(!ov||!fr) return;
  function open(){
    if(!fr.getAttribute('src')) fr.src='stellar-bets.html';
    ov.style.display='block'; document.body.classList.add('oxStellar');
    try{ if(typeof window.oxCloseNews==='function') window.oxCloseNews(); }catch(e){}
  }
  function close(){ ov.style.display='none'; document.body.classList.remove('oxStellar'); }
  window.oxOpenStellar=open; window.oxCloseStellar=close;
  var b=document.getElementById('stellarBtn'); if(b) b.addEventListener('click',open);
  // the AI mascot now opens Stellar Bets on a real tap; programmatic clicks (AI Signals card, voice) still open Zeal
  document.addEventListener('click',function(e){
    if(!e.isTrusted) return;
    var f=e.target.closest&&e.target.closest('#zealFab');
    if(!f) return; e.stopImmediatePropagation(); e.preventDefault(); open();
  },true);
  function retitle(){ var f=document.getElementById('zealFab'); if(f) f.title='Stellar Bets — tap to play'; }
  retitle();
  window.addEventListener('message',function(e){ if(e.data&&e.data.type==='ox-close-stellar') close(); });
})();
</script>
```

```html
<div id="payOverlay" style="display:none;position:fixed;inset:0;z-index:206;background:var(--kb-070b14);">
        <iframe id="payFrame" title="Pay" style="width:100%;height:100%;border:none;background:var(--kb-070b14);" allow="publickey-credentials-get *; publickey-credentials-create *; clipboard-write"></iframe>
      </div>
```

```html
/* Pay page overlay: opens from the Pay button or from Stellar Bets; back returns to where you came from. */
(function(){
  var ov=document.getElementById('payOverlay'), fr=document.getElementById('payFrame');
  if(!ov||!fr) return;
  function open(){
    if(!fr.getAttribute('src')) fr.src='pay.html';
    ov.style.display='block'; document.body.classList.add('oxPay');
    try{ if(typeof window.oxCloseNews==='function') window.oxCloseNews(); }catch(e){}
  }
  function close(){ ov.style.display='none'; document.body.classList.remove('oxPay'); }
  window.oxOpenPay=open; window.oxClosePay=close;
  var b=document.getElementById('payBtn'); if(b) b.addEventListener('click',open);
  window.addEventListener('message',function(e){
    var t=e.data&&e.data.type;
    if(t==='ox-close-pay') close();
    else if(t==='ox-open-pay') open();
    else if(t==='ox-open-stellar'){ close(); if(typeof window.oxOpenStellar==='function') window.oxOpenStellar(); }
  });
})();
</script>
```
