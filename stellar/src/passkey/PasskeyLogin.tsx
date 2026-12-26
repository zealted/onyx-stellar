import { useState } from "react";
import { useWallet } from "./WalletContext";

const btn: React.CSSProperties = { padding: "10px 14px", marginRight: 8, borderRadius: 8, cursor: "pointer" };

export default function PasskeyLogin() {
  const { address, balance, busy, message, signUp, logIn, logOut, fund } = useWallet();
  const [username, setUsername] = useState("");

  return (
    <div style={{ border: "1px solid #444", borderRadius: 10, padding: 12, margin: "12px 0" }}>
      {address ? (
        <>
          <div>Signed in: {address.slice(0, 6)}...{address.slice(-4)}</div>
          <div>Balance: {balance} XLM (test)</div>
          <button style={btn} disabled={busy} onClick={fund}>Get test funds</button>
          <button style={btn} disabled={busy} onClick={logOut}>Log out</button>
        </>
      ) : (
        <>
          <div style={{ marginBottom: 8 }}>No seed phrase. Use your fingerprint or face.</div>
          <input
            placeholder="Choose a username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            style={{ marginBottom: 8, display: "block" }}
          />
          <button style={btn} disabled={busy || !username.trim()} onClick={() => signUp(username.trim())}>Sign up</button>
          <button style={btn} disabled={busy} onClick={logIn}>Log in</button>
        </>
      )}
      {message && <div style={{ marginTop: 8 }}>{message}</div>}
    </div>
  );
}
