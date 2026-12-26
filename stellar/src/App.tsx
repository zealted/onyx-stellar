import { WalletProvider } from "./passkey/WalletContext";
import PasskeyLogin from "./passkey/PasskeyLogin";
import PasskeyBetPanel from "./passkey/PasskeyBetPanel";

export default function App() {
  return (
    <WalletProvider>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif" }}>
        <h3 style={{ marginBottom: 4 }}>ONYXCAPITAL on Stellar</h3>
        <div style={{ opacity: 0.7, fontSize: 13, marginBottom: 8 }}>
          Testnet only. Test coins, no real money. Fees are paid for you.
        </div>
        <PasskeyLogin />
        <PasskeyBetPanel />
      </div>
    </WalletProvider>
  );
}
