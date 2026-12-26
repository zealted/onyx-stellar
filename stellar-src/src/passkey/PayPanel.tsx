import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { StrKey } from "@stellar/stellar-sdk";
import { useWallet } from "./WalletContext";
import { account } from "./smartAccountClient";
import { CFG } from "../config";

const box: React.CSSProperties = { border: "1px solid #444", borderRadius: 10, padding: 12, margin: "12px 0" };
const btn: React.CSSProperties = { padding: "10px 14px", marginRight: 8, borderRadius: 8, cursor: "pointer" };
const lbl: React.CSSProperties = { display: "block", fontSize: 12, opacity: 0.85, margin: "10px 0 4px" };
const inp: React.CSSProperties = {
  flex: "none", width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 8,
  border: "1px solid #444", background: "#0b0b10", color: "inherit", font: "inherit",
};

const AMOUNT_RE = /^\d+(\.\d{1,7})?$/;
const validAddr = (a: string) => {
  try { return StrKey.isValidContract(a) || StrKey.isValidEd25519PublicKey(a); } catch { return false; }
};
const validContract = (a: string) => { try { return StrKey.isValidContract(a); } catch { return false; } };
// "" or "XLM" means the native test coin. Anything else must be a token contract address (C...).
const isNative = (t: string) => !t.trim() || t.trim().toLowerCase() === "xlm" || t.trim().toLowerCase() === "native";

export default function PayPanel() {
  const { address, balance, busy, refreshBalance } = useWallet();
  const q = useMemo(() => new URLSearchParams(window.location.search), []);

  // ----- Receive: make a link + QR -----
  const [rToken, setRToken] = useState("XLM");
  const [rAmount, setRAmount] = useState("");
  const [rNote, setRNote] = useState("");
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);

  const link = useMemo(() => {
    if (!address) return "";
    const p = new URLSearchParams();
    p.set("to", address);
    if (!isNative(rToken)) p.set("token", rToken.trim());
    if (rAmount) p.set("amount", rAmount);
    if (rNote.trim()) p.set("note", rNote.trim().slice(0, 80));
    return window.location.origin + "/pay?" + p.toString();
  }, [address, rToken, rAmount, rNote]);

  useEffect(() => {
    let live = true;
    if (!link) { setQr(""); return; }
    QRCode.toDataURL(link, { width: 240, margin: 2, errorCorrectionLevel: "M" })
      .then((u: string) => { if (live) setQr(u); })
      .catch(() => { if (live) setQr(""); });
    return () => { live = false; };
  }, [link]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  };

  // ----- Send: prefilled from the link -----
  const [sTo, setSTo] = useState(q.get("to") ?? "");
  const [sToken, setSToken] = useState(q.get("token") ?? "XLM");
  const [sAmount, setSAmount] = useState(q.get("amount") ?? "");
  const note = q.get("note") ?? "";
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const fromLink = !!q.get("to");

  const send = async () => {
    setMsg("");
    const to = sTo.trim();
    if (!validAddr(to)) return setMsg("That receiver address is not valid.");
    if (to === address) return setMsg("You can't pay yourself.");
    if (!AMOUNT_RE.test(sAmount) || Number(sAmount) <= 0) return setMsg("Enter an amount like 10 or 2.5 (up to 7 decimals).");
    if (!isNative(sToken) && !validContract(sToken.trim())) return setMsg("The coin must be XLM or a token address starting with C.");
    const tokenId = isNative(sToken) ? CFG.nativeToken : sToken.trim();
    if (isNative(sToken) && Number(sAmount) > Number(balance)) return setMsg("Not enough balance.");
    setSending(true);
    try {
      const result: any = await account.transfer(tokenId, to, Number(sAmount));
      // The kit reports a failed transaction in the result. try/catch alone will NOT catch it.
      if (!result.success) throw result.error;
      setMsg("Sent. Tx: " + result.hash);
      await refreshBalance();
    } catch (e: any) {
      const name = e?.name ?? e?.cause?.name;
      if (name === "NotAllowedError" || name === "AbortError") return; // closed the passkey prompt
      setMsg("Failed: " + (e?.message ?? e));
    } finally {
      setSending(false);
    }
  };

  if (!address) {
    return <div style={box}>{fromLink ? "Log in above to pay this request." : "Sign up or log in above to send or receive."}</div>;
  }

  return (
    <div>
      {fromLink && (
        <div style={{ ...box, borderColor: "#c9a24b" }}>
          <b>Payment request</b>
          <div style={{ marginTop: 6 }}>Check the details, then press Send.</div>
          {note && <div style={{ marginTop: 6 }}>Note: {note}</div>}
        </div>
      )}

      <div style={box}>
        <b>Send</b>
        <label style={lbl}>Receiver address</label>
        <input style={inp} value={sTo} onChange={(e) => setSTo(e.target.value)} placeholder="C... or G..." />
        <label style={lbl}>Coin (XLM, or a token address)</label>
        <input style={inp} value={sToken} onChange={(e) => setSToken(e.target.value)} placeholder="XLM" />
        <label style={lbl}>Amount</label>
        <input style={inp} value={sAmount} onChange={(e) => setSAmount(e.target.value)} placeholder="e.g. 10" inputMode="decimal" />
        <div style={{ margin: "12px 0 0" }}>
          <button style={btn} disabled={busy || sending || !sTo || !sAmount} onClick={send}>
            {sending ? "Sending..." : "Send"}
          </button>
        </div>
        {msg && <div style={{ marginTop: 8, wordBreak: "break-all" }}>{msg}</div>}
      </div>

      <div style={box}>
        <b>Receive: make a pay link and QR</b>
        <label style={lbl}>Coin (XLM, or a token address)</label>
        <input style={inp} value={rToken} onChange={(e) => setRToken(e.target.value)} placeholder="XLM" />
        <label style={lbl}>Amount (optional)</label>
        <input style={inp} value={rAmount} onChange={(e) => setRAmount(e.target.value)} placeholder="e.g. 10" inputMode="decimal" />
        <label style={lbl}>Note for the payer (optional, not stored on the network)</label>
        <input style={inp} value={rNote} onChange={(e) => setRNote(e.target.value)} placeholder="e.g. Lunch" maxLength={80} />
        {qr && (
          <div style={{ marginTop: 12 }}>
            <img src={qr} alt="Pay QR code" width={240} height={240} style={{ background: "#fff", borderRadius: 8 }} />
          </div>
        )}
        <div style={{ margin: "10px 0 4px", wordBreak: "break-all", fontSize: 12, opacity: 0.8 }}>{link}</div>
        <button style={btn} onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
      </div>
    </div>
  );
}
