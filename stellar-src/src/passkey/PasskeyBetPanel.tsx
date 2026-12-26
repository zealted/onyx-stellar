import { useState, useCallback } from "react";
import { useWallet } from "./WalletContext";
import { getSafePrice, createBet, joinBet, cancelBet, settleBet, listBets, type BetView } from "./betsWithPasskey";

const box: React.CSSProperties = { border: "1px solid #444", borderRadius: 10, padding: 12, margin: "12px 0" };
const btn: React.CSSProperties = { padding: "8px 12px", marginRight: 8, borderRadius: 8, cursor: "pointer" };
// Keep this list the same as COINS in price-feeder-multi.js
const COINS = ["BTC", "ETH", "XRP", "BNB", "SOL", "DOGE", "ADA", "TRX", "AVAX", "LINK"];
const lbl: React.CSSProperties = { display: "inline-flex", flexDirection: "column", gap: 4, fontSize: 12, opacity: 0.85 };

export default function PasskeyBetPanel() {
  const { address, refreshBalance } = useWallet();
  const [symbol, setSymbol] = useState("BTC");
  const [price, setPrice] = useState("");
  const [target, setTarget] = useState("");
  const [stake, setStake] = useState("");
  const [minutes, setMinutes] = useState("10");
  const [bets, setBets] = useState<BetView[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (fn: () => Promise<any>) => {
    setBusy(true);
    setMsg("");
    try {
      const r = await fn();
      if (r?.hash) setMsg(`Done. Tx: ${r.hash}`);
      await refreshBalance();
    } catch (e: any) {
      const name = e?.name ?? e?.cause?.name;
      if (name === "NotAllowedError" || name === "AbortError") return; // closed the passkey prompt
      setMsg(`Failed: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  }, [refreshBalance]);

  const reload = async () => setBets(await listBets());
  const act = (fn: () => Promise<any>) => run(async () => { const r = await fn(); await reload(); return r; });

  if (!address) return <div style={box}>Sign up or log in to use bets.</div>;

  return (
    <div>
      <div style={box}>
        <b>Safe price (price guard)</b>
        <div style={{ margin: "8px 0" }}>
          <select value={symbol} onChange={(e) => { setSymbol(e.target.value); setPrice(""); }} style={{ width: 110 }}>{COINS.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <button style={{ ...btn, marginLeft: 8 }} disabled={busy}
            onClick={() => run(async () => { setPrice(await getSafePrice(symbol)); })}>Get price</button>
        </div>
        {price && <div>Median price: <b>{price}</b></div>}
        <small>If oracles are stale or disagree, this fails on purpose.</small>
      </div>

      <div style={box}>
        <b>New bet: {symbol} at or above target</b>
        <div style={{ margin: "8px 0" }}>
          <label style={lbl}>Target price (USD)<input placeholder="e.g. 44600" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
          <label style={{ ...lbl, marginLeft: 8 }}>Stake (test XLM)<input placeholder="e.g. 100" value={stake} onChange={(e) => setStake(e.target.value)} /></label>
          <label style={{ ...lbl, marginLeft: 8 }}>Ends in (minutes)<input placeholder="10" value={minutes} onChange={(e) => setMinutes(e.target.value)} style={{ width: 70 }} /></label>
        </div>
        <button style={btn} disabled={busy || !target || !stake}
          onClick={() => act(() => createBet(address, symbol, target, stake, Math.floor(Date.now() / 1000) + Number(minutes) * 60))}>
          Create bet
        </button>
      </div>

      <div style={box}>
        <b>Bets</b>
        <button style={{ ...btn, marginLeft: 8 }} disabled={busy} onClick={() => run(reload)}>Refresh</button>
        {bets.map((b) => (
          <div key={b.id} style={{ borderTop: "1px solid #333", marginTop: 8, paddingTop: 8 }}>
            <div>#{b.id} {b.status} | target {b.target} | stake {b.stake}</div>
            <div>Ends: {new Date(b.deadline * 1000).toLocaleString()}</div>
            {b.status === "Open" && b.creator !== address && (
              <button style={btn} disabled={busy} onClick={() => act(() => joinBet(address, b.id))}>Join (bet below)</button>
            )}
            {b.status === "Open" && b.creator === address && (
              <button style={btn} disabled={busy} onClick={() => act(() => cancelBet(b.id))}>Cancel</button>
            )}
            {b.status === "Matched" && (
              <button style={btn} disabled={busy} onClick={() => act(() => settleBet(b.id))}>Settle</button>
            )}
          </div>
        ))}
      </div>
      {msg && <div style={{ wordBreak: "break-all" }}>{msg}</div>}
    </div>
  );
}
