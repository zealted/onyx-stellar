import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { StrKey } from "@stellar/stellar-sdk";
import { useWallet } from "./WalletContext";
import { account } from "./smartAccountClient";
import { CFG } from "../config";
import { loadIncoming, type Incoming } from "./incoming";

/* ---------- helpers ---------- */
const AMOUNT_RE = /^\d+(\.\d{1,7})?$/;
const validAddr = (a: string) => { try { return StrKey.isValidContract(a) || StrKey.isValidEd25519PublicKey(a); } catch { return false; } };
const validContract = (a: string) => { try { return StrKey.isValidContract(a); } catch { return false; } };
const short = (a: string) => (a.length > 14 ? a.slice(0, 6) + "…" + a.slice(-5) : a);
const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hueOf = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % 360; };
const reduced = () => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const explorer = (hash: string) => "https://stellar.expert/explorer/testnet/tx/" + hash;

async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { return false; }
}
function ago(ms: number) {
  const s = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return Math.floor(s / 86400) + " d ago";
}

type Activity = { hash: string; to: string; amount: string; token: string; at: number };
const actKey = (addr: string) => "onyx_pay_activity_v1:" + addr;
function loadActivity(addr: string): Activity[] {
  try { const r = JSON.parse(localStorage.getItem(actKey(addr)) || "[]"); return Array.isArray(r) ? r : []; } catch { return []; }
}
function saveActivity(addr: string, list: Activity[]) {
  try { localStorage.setItem(actKey(addr), JSON.stringify(list.slice(0, 30))); } catch { /* storage may be blocked */ }
}

function useCountUp(target: number) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reduced()) { setV(target); from.current = target; return; }
    const start = performance.now(), a = from.current, dur = 800;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const cur = a + (target - a) * (1 - Math.pow(1 - p, 3));
      setV(cur); from.current = cur;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

function burst() {
  if (reduced()) return;
  const c = document.createElement("canvas");
  c.className = "oc-confetti";
  c.width = window.innerWidth; c.height = window.innerHeight;
  document.body.appendChild(c);
  const g = c.getContext("2d");
  if (!g) { c.remove(); return; }
  const cols = ["#f6e4a6", "#d9ab3f", "#8c611a", "#fff8e0", "#4fd1a1"];
  const ps = Array.from({ length: 140 }, () => ({
    x: c.width / 2, y: c.height * 0.55,
    vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 15 - 4,
    w: 5 + Math.random() * 6, h: 3 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
    col: cols[Math.floor(Math.random() * cols.length)],
  }));
  const t0 = performance.now();
  const frame = (t: number) => {
    const k = t - t0;
    g.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.vy += 0.38; p.vx *= 0.992; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.globalAlpha = Math.max(0, 1 - k / 1900);
      g.fillStyle = p.col; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
    }
    if (k < 1900) requestAnimationFrame(frame); else c.remove();
  };
  requestAnimationFrame(frame);
}

/* ---------- icons ---------- */
const PATHS: Record<string, string> = {
  send: "M5 12h14M13 6l6 6-6 6",
  receive: "M19 12H5M11 6l-6 6 6 6",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  copy: "M9 9h10v10H9zM5 15V5h10",
  scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16",
  check: "M5 12.5l4.5 4.5L19 7.5",
  share: "M12 3v12M7 8l5-5 5 5M5 14v5h14v-5",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  close: "M6 6l12 12M18 6L6 18",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  out: "M7 17L17 7M8 7h9v9",
  plus: "M12 5v14M5 12h14",
};
const Ico = ({ n, size = 18 }: { n: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[n]} />
  </svg>
);

/* ---------- the onyx card ---------- */
function OnyxCard({ address, balance, locked, onCopy }: { address?: string | null; balance: number; locked?: boolean; onCopy?: () => void }) {
  const shown = useCountUp(locked ? 0 : balance);
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget, r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--mx", x * 100 + "%"); el.style.setProperty("--my", y * 100 + "%");
    el.style.setProperty("--ry", (x - 0.5) * 12 + "deg"); el.style.setProperty("--rx", (0.5 - y) * 12 + "deg");
  };
  const leave = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg");
  };
  const h = address ? hueOf(address) : 40;
  return (
    <div className={"oc-card" + (locked ? " is-locked" : "")} onPointerMove={move} onPointerLeave={leave}>
      <svg className="oc-card-pattern" aria-hidden="true">
        <defs>
          <pattern id="ocKey" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M3 25V3h22v17H9V9h10v5h-5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#ocKey)" />
      </svg>
      <div className="oc-card-sheen" />
      <div className="oc-card-top">
        <img src="media/logo.png" alt="Onyx Capital" className="oc-card-logo" />
        <span className="oc-net"><i />Testnet</span>
      </div>
      <div className="oc-card-mid">
        <div className="oc-card-label">Balance</div>
        <div className="oc-bal">
          <span className="oc-bal-num">{locked ? "\u2022\u2022\u2022\u2022\u2022\u2022" : fmt(shown)}</span>
          <span className="oc-bal-unit">XLM</span>
        </div>
      </div>
      <div className="oc-card-bot">
        {address ? (
          <button className="oc-addr" onClick={onCopy} title="Copy address">
            <span className="oc-avatar" style={{ background: "conic-gradient(from 90deg, hsl(" + h + " 70% 60%), hsl(" + ((h + 70) % 360) + " 70% 45%), hsl(" + h + " 70% 60%))" }} />
            <span className="oc-addr-text">{short(address)}</span>
            <Ico n="copy" size={15} />
          </button>
        ) : (
          <span className="oc-locked-note">Sign in to unlock your card</span>
        )}
      </div>
    </div>
  );
}

/* ---------- scanner ---------- */
function Scanner({ onResult, onClose }: { onResult: (t: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stop = false, stream: MediaStream | null = null, raf = 0;
    const BD = (window as any).BarcodeDetector;
    if (!BD) { setErr("This browser can't scan QR codes here. Use your phone's camera app. It opens the pay link."); return; }
    (async () => {
      try {
        const det = new BD({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stop || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = stream; await video.current.play();
        const loop = async () => {
          if (stop || !video.current) return;
          try {
            const codes = await det.detect(video.current);
            if (codes && codes[0]?.rawValue) { onResult(codes[0].rawValue); return; }
          } catch { /* keep trying */ }
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch { setErr("Camera access was blocked. Allow the camera in your browser settings and try again."); }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onResult]);
  return (
    <div className="oc-scrim" onClick={onClose}>
      <div className="oc-sheet oc-scan" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Scan a QR code">
        <div className="oc-sheet-head"><h3>Scan to pay</h3><button className="oc-x" onClick={onClose} aria-label="Close"><Ico n="close" /></button></div>
        {err ? <p className="oc-muted">{err}</p> : (
          <div className="oc-viewfinder"><video ref={video} muted playsInline /><i className="a" /><i className="b" /><i className="c" /><i className="d" /><b className="oc-laser" /></div>
        )}
      </div>
    </div>
  );
}

/* ---------- main app ---------- */
type Tab = "send" | "receive" | "activity";
type Phase = "review" | "sending" | "done" | "error";

export default function PayApp() {
  const { address, balance, busy, message, signUp, logIn, logOut, fund, refreshBalance } = useWallet();
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  const fromLink = !!q.get("to");
  const note = q.get("note") ?? "";

  const [tab, setTab] = useState<Tab>("send");
  const [toasts, setToasts] = useState<{ id: number; text: string; bad?: boolean }[]>([]);
  const toast = useCallback((text: string, bad?: boolean) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  // login
  const [username, setUsername] = useState("");

  // send
  const [sTo, setSTo] = useState(q.get("to") ?? "");
  const [sMode, setSMode] = useState<"xlm" | "token">(q.get("token") ? "token" : "xlm");
  const [sToken, setSToken] = useState(q.get("token") ?? "");
  const [sAmount, setSAmount] = useState(q.get("amount") ?? "");
  const [tried, setTried] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [phase, setPhase] = useState<Phase>("review");
  const [result, setResult] = useState<{ hash: string; error: string }>({ hash: "", error: "" });
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<number>(0);
  const [scanOpen, setScanOpen] = useState(false);

  // receive
  const [rMode, setRMode] = useState<"xlm" | "token">("xlm");
  const [rToken, setRToken] = useState("");
  const [rAmount, setRAmount] = useState("");
  const [rNote, setRNote] = useState("");
  const [qr, setQr] = useState("");

  // activity
  const [acts, setActs] = useState<Activity[]>([]);
  useEffect(() => { setActs(address ? loadActivity(address) : []); }, [address]);
  const [got, setGot] = useState<Incoming[]>([]);
  useEffect(() => {
    setGot([]);
    if (!address) return;
    let off = false;
    const load = () => loadIncoming(address)
      .then((l) => { if (!off) setGot(l); })
      .catch((e) => console.warn("Could not load received payments", e));
    load();
    const t = window.setInterval(load, 20000);
    return () => { off = true; window.clearInterval(t); };
  }, [address]);
  const feed = useMemo(() => [
    ...acts.map((a) => ({ key: "s" + a.hash, hash: a.hash, inn: false, other: a.to, amount: a.amount, token: a.token, at: a.at })),
    ...got.map((g, i) => ({ key: "r" + g.hash + i, hash: g.hash, inn: true, other: g.from, amount: g.amount, token: "XLM", at: g.at })),
  ].sort((a, b) => b.at - a.at), [acts, got]);

  const bal = Number(balance) || 0;
  const tokenId = sMode === "xlm" ? CFG.nativeToken : sToken.trim();
  const tokenLabel = sMode === "xlm" ? "XLM" : short(sToken.trim());

  const errors = useMemo(() => {
    const e: { to?: string; token?: string; amount?: string } = {};
    const to = sTo.trim();
    if (!validAddr(to)) e.to = "Enter a valid receiver address that starts with C or G.";
    else if (to === address) e.to = "You can't pay yourself.";
    if (sMode === "token" && !validContract(sToken.trim())) e.token = "Enter the token address. It starts with C.";
    if (!AMOUNT_RE.test(sAmount) || Number(sAmount) <= 0) e.amount = "Enter an amount like 10 or 2.5.";
    else if (sMode === "xlm" && Number(sAmount) > bal) e.amount = "That's more than your balance.";
    return e;
  }, [sTo, sToken, sMode, sAmount, address, bal]);
  const ok = !errors.to && !errors.token && !errors.amount;

  const recents = useMemo(() => {
    const seen = new Set<string>(); const out: string[] = [];
    for (const a of acts) { if (!seen.has(a.to)) { seen.add(a.to); out.push(a.to); } if (out.length >= 4) break; }
    return out;
  }, [acts]);

  const review = () => { setTried(true); if (!ok) return; setPhase("review"); setSheet(true); };

  const confirm = useCallback(async () => {
    setPhase("sending");
    try {
      const r: any = await account.transfer(tokenId, sTo.trim(), Number(sAmount));
      // The kit reports a failed transaction in the result. try/catch alone will NOT catch it.
      if (!r.success) throw r.error;
      setResult({ hash: r.hash, error: "" });
      const item: Activity = { hash: r.hash, to: sTo.trim(), amount: sAmount, token: tokenLabel, at: Date.now() };
      if (address) { const next = [item, ...loadActivity(address)]; saveActivity(address, next); setActs(next.slice(0, 30)); }
      setPhase("done"); burst(); refreshBalance();
    } catch (e: any) {
      const name = e?.name ?? e?.cause?.name;
      if (name === "NotAllowedError" || name === "AbortError") { setPhase("review"); return; } // closed the passkey prompt
      setResult({ hash: "", error: String(e?.message ?? e) });
      setPhase("error");
    }
  }, [tokenId, sTo, sAmount, tokenLabel, address, refreshBalance]);

  const holdStart = () => { if (phase !== "review") return; setHolding(true); holdTimer.current = window.setTimeout(() => { setHolding(false); confirm(); }, 750); };
  const holdEnd = () => { setHolding(false); window.clearTimeout(holdTimer.current); };

  const closeSheet = () => {
    holdEnd();
    if (phase === "sending") return;
    if (phase === "done") { setSAmount(""); setTried(false); setTab("activity"); }
    setSheet(false);
  };

  const onScan = useCallback((text: string) => {
    setScanOpen(false);
    try {
      const u = new URL(text);
      const to = u.searchParams.get("to");
      if (to) {
        setSTo(to);
        const tk = u.searchParams.get("token");
        if (tk) { setSMode("token"); setSToken(tk); } else { setSMode("xlm"); setSToken(""); }
        setSAmount(u.searchParams.get("amount") ?? "");
        toast("Payment details filled in"); return;
      }
    } catch { /* not a link */ }
    if (validAddr(text.trim())) { setSTo(text.trim()); toast("Receiver filled in"); } else toast("That QR code isn't a payment request", true);
  }, [toast]);

  // receive link + qr
  const link = useMemo(() => {
    if (!address) return "";
    const p = new URLSearchParams();
    p.set("to", address);
    if (rMode === "token" && rToken.trim()) p.set("token", rToken.trim());
    if (rAmount) p.set("amount", rAmount);
    if (rNote.trim()) p.set("note", rNote.trim().slice(0, 80));
    return window.location.origin + "/pay?" + p.toString();
  }, [address, rMode, rToken, rAmount, rNote]);
  useEffect(() => {
    let live = true;
    if (!link) { setQr(""); return; }
    QRCode.toDataURL(link, { width: 300, margin: 2, errorCorrectionLevel: "M", color: { dark: "#0a0a0d", light: "#fffaf0" } })
      .then((u: string) => { if (live) setQr(u); }).catch(() => { if (live) setQr(""); });
    return () => { live = false; };
  }, [link]);
  const rBad = (rMode === "token" && rToken.trim() !== "" && !validContract(rToken.trim())) || (rAmount !== "" && !AMOUNT_RE.test(rAmount));

  const share = async () => {
    const nav: any = navigator;
    if (nav.share) { try { await nav.share({ title: "Pay me on ONYXCAPITAL", url: link }); return; } catch { return; } }
    toast((await copyText(link)) ? "Link copied" : "Couldn't copy. Select the link and copy it.", false);
  };
  const saveQr = () => { const a = document.createElement("a"); a.href = qr; a.download = "onyxcapital-pay-qr.png"; a.click(); };

  /* ----- signed out ----- */
  if (!address) {
    return (
      <main className="oc-main oc-hero">
        <section className="oc-hero-copy">
          <h1>{fromLink ? "Log in to pay this request" : "Pay and get paid in seconds"}</h1>
          <p className="oc-lede">No seed phrase and no network fees. Your fingerprint or face is your key.</p>
          <OnyxCard balance={0} locked />
        </section>
        <section className="oc-panel oc-auth">
          <h2>Your wallet</h2>
          <label className="oc-field">
            <span>Username</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Pick a name for a new wallet" autoComplete="username" />
          </label>
          <button className="oc-btn oc-gold" disabled={busy || !username.trim()} onClick={() => signUp(username.trim())}>
            {busy ? "Working…" : "Create wallet"}
          </button>
          <div className="oc-or"><span>or</span></div>
          <button className="oc-btn oc-ghost" disabled={busy} onClick={logIn}>Log in with passkey</button>
          {message && <p className="oc-error" role="alert">{message}</p>}
          {fromLink && <p className="oc-muted">Someone sent you a payment request. Log in, then check the details before you send.</p>}
        </section>
      </main>
    );
  }

  /* ----- signed in ----- */
  const idx = tab === "send" ? 0 : tab === "receive" ? 1 : 2;
  return (
    <main className="oc-main oc-app">
      <aside className="oc-side">
        <OnyxCard address={address} balance={bal} onCopy={async () => toast((await copyText(address)) ? "Address copied" : "Couldn't copy the address", false)} />
        <div className="oc-row">
          <button className="oc-btn oc-ghost" disabled={busy} onClick={fund}><Ico n="plus" size={16} />Get test funds</button>
          <button className="oc-btn oc-ghost" disabled={busy} onClick={logOut}>Log out</button>
        </div>
        {message && <p className="oc-error" role="alert">{message}</p>}
      </aside>

      <section className="oc-panel oc-work">
        <div className="oc-tabs" data-i={idx} role="tablist">
          <i className="oc-tab-ind" />
          {(["send", "receive", "activity"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              <Ico n={t === "send" ? "send" : t === "receive" ? "receive" : "clock"} size={16} />
              {t === "send" ? "Send" : t === "receive" ? "Receive" : "Activity"}
            </button>
          ))}
        </div>

        {tab === "send" && (
          <div className="oc-pane" key="send">
            {fromLink && (
              <div className="oc-request">
                <Ico n="link" />
                <div><b>Payment request</b><span>{note ? "Note: " + note : "Check the details, then review and send."}</span></div>
              </div>
            )}
            <label className="oc-field">
              <span>Receiver</span>
              <div className="oc-input-row">
                <input value={sTo} onChange={(e) => setSTo(e.target.value)} placeholder="Wallet address (C… or G…)" spellCheck={false} />
                <button className="oc-icon-btn" onClick={() => setScanOpen(true)} aria-label="Scan a QR code"><Ico n="scan" /></button>
              </div>
              {tried && errors.to && <em className="oc-err">{errors.to}</em>}
            </label>
            {recents.length > 0 && (
              <div className="oc-chips">
                {recents.map((r) => (
                  <button key={r} className="oc-chip" onClick={() => setSTo(r)}>
                    <span className="oc-avatar sm" style={{ background: "hsl(" + hueOf(r) + " 65% 55%)" }} />{short(r)}
                  </button>
                ))}
              </div>
            )}
            <div className="oc-field">
              <span>Coin</span>
              <div className="oc-seg">
                <button className={sMode === "xlm" ? "on" : ""} onClick={() => setSMode("xlm")}>XLM</button>
                <button className={sMode === "token" ? "on" : ""} onClick={() => setSMode("token")}>Other token</button>
              </div>
              {sMode === "token" && (
                <input className="oc-mt" value={sToken} onChange={(e) => setSToken(e.target.value)} placeholder="Token address (C…)" spellCheck={false} />
              )}
              {tried && errors.token && <em className="oc-err">{errors.token}</em>}
            </div>
            <label className="oc-field">
              <span>Amount</span>
              <div className="oc-amount">
                <input value={sAmount} onChange={(e) => setSAmount(e.target.value)} placeholder="0.00" inputMode="decimal" />
                <b>{sMode === "xlm" ? "XLM" : "tokens"}</b>
              </div>
              {tried && errors.amount && <em className="oc-err">{errors.amount}</em>}
            </label>
            <div className="oc-chips">
              {["10", "50", "100"].map((v) => <button key={v} className="oc-chip" onClick={() => setSAmount(v)}>{v}</button>)}
              {sMode === "xlm" && <button className="oc-chip" onClick={() => setSAmount(String(bal))}>Max</button>}
            </div>
            <button className="oc-btn oc-gold oc-wide" onClick={review}>Review payment</button>
          </div>
        )}

        {tab === "receive" && (
          <div className="oc-pane" key="receive">
            <div className="oc-field">
              <span>Coin</span>
              <div className="oc-seg">
                <button className={rMode === "xlm" ? "on" : ""} onClick={() => setRMode("xlm")}>XLM</button>
                <button className={rMode === "token" ? "on" : ""} onClick={() => setRMode("token")}>Other token</button>
              </div>
              {rMode === "token" && <input className="oc-mt" value={rToken} onChange={(e) => setRToken(e.target.value)} placeholder="Token address (C…)" spellCheck={false} />}
            </div>
            <div className="oc-two">
              <label className="oc-field"><span>Amount (optional)</span><input value={rAmount} onChange={(e) => setRAmount(e.target.value)} placeholder="Any amount" inputMode="decimal" /></label>
              <label className="oc-field"><span>Note (optional)</span><input value={rNote} onChange={(e) => setRNote(e.target.value)} placeholder="e.g. Lunch" maxLength={80} /></label>
            </div>
            {rBad && <em className="oc-err">Check the amount or token address.</em>}
            <div className="oc-qr">
              <div className="oc-qr-frame">
                <i className="a" /><i className="b" /><i className="c" /><i className="d" />
                {qr ? <img src={qr} alt="Pay QR code" width={220} height={220} /> : <div className="oc-qr-skel" />}
              </div>
              <p className="oc-muted oc-qr-hint">Anyone who scans this can pay you. The note is shown to the payer only and isn't stored on the network.</p>
            </div>
            <div className="oc-row">
              <button className="oc-btn oc-gold" disabled={rBad} onClick={async () => toast((await copyText(link)) ? "Link copied" : "Couldn't copy the link", false)}><Ico n="link" size={16} />Copy link</button>
              <button className="oc-btn oc-ghost" disabled={rBad} onClick={share}><Ico n="share" size={16} />Share</button>
              <button className="oc-btn oc-ghost" disabled={!qr} onClick={saveQr}><Ico n="download" size={16} />Save QR</button>
            </div>
          </div>
        )}

        {tab === "activity" && (
          <div className="oc-pane" key="activity">
            {feed.length === 0 ? (
              <div className="oc-empty">
                <Ico n="clock" size={28} />
                <p>No payments yet.</p>
                <span>Payments you send from this browser and XLM you receive show up here.</span>
                <button className="oc-btn oc-gold" onClick={() => setTab("send")}>Send a payment</button>
              </div>
            ) : (
              <ul className="oc-list">
                {feed.map((a) => (
                  <li key={a.key}>
                    <span className="oc-dir" style={a.inn ? { transform: "rotate(180deg)" } : undefined}><Ico n="out" size={16} /></span>
                    <div className="oc-li-main"><b>{a.inn ? "Received" : "Sent"} {a.amount} {a.token}</b><span>{a.inn ? "from" : "to"} {short(a.other)}</span></div>
                    <div className="oc-li-side"><span>{ago(a.at)}</span><a href={explorer(a.hash)} target="_blank" rel="noopener noreferrer">View</a></div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {sheet && (
        <div className="oc-scrim" onClick={closeSheet}>
          <div className="oc-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Payment">
            {phase === "done" ? (
              <div className="oc-done">
                <svg className="oc-tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M14 27l8 8 16-17" /></svg>
                <h3>Payment sent</h3>
                <p className="oc-muted">{sAmount} {tokenLabel} to {short(sTo.trim())}</p>
                <a className="oc-link" href={explorer(result.hash)} target="_blank" rel="noopener noreferrer">View on the explorer</a>
                <button className="oc-btn oc-gold oc-wide" onClick={closeSheet}>Done</button>
              </div>
            ) : phase === "error" ? (
              <div className="oc-done">
                <h3>Payment failed</h3>
                <p className="oc-error oc-break">{result.error || "Something went wrong."}</p>
                <p className="oc-muted">Nothing was sent. Check the details and try again.</p>
                <button className="oc-btn oc-gold oc-wide" onClick={() => setPhase("review")}>Try again</button>
                <button className="oc-btn oc-ghost oc-wide" onClick={closeSheet}>Close</button>
              </div>
            ) : (
              <>
                <div className="oc-sheet-head"><h3>Review payment</h3><button className="oc-x" onClick={closeSheet} aria-label="Close"><Ico n="close" /></button></div>
                <div className="oc-sum">
                  <div className="oc-sum-amt"><span>{sAmount}</span><b>{tokenLabel}</b></div>
                  <dl>
                    <div><dt>To</dt><dd className="oc-break">{sTo.trim()}</dd></div>
                    <div><dt>Network fee</dt><dd>Free. We pay it for you.</dd></div>
                    {note && sTo.trim() === q.get("to") && <div><dt>Note</dt><dd>{note}</dd></div>}
                  </dl>
                </div>
                <button
                  className="oc-hold" data-holding={holding} disabled={phase === "sending"}
                  onPointerDown={holdStart} onPointerUp={holdEnd} onPointerLeave={holdEnd} onPointerCancel={holdEnd}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); confirm(); } }}
                >
                  <i />
                  <span>{phase === "sending" ? "Waiting for your passkey…" : "Hold to send"}</span>
                </button>
                <p className="oc-muted oc-center">Press and hold the button to confirm. Keyboard: press Enter.</p>
              </>
            )}
          </div>
        </div>
      )}

      {scanOpen && <Scanner onResult={onScan} onClose={() => setScanOpen(false)} />}

      <div className="oc-toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={"oc-toast" + (t.bad ? " bad" : "")}>{t.bad ? null : <Ico n="check" size={16} />}{t.text}</div>)}
      </div>
    </main>
  );
}
