import { createRoot } from "react-dom/client";
import { WalletProvider } from "./passkey/WalletContext";
import PayApp from "./passkey/PayApp";

createRoot(document.getElementById("root")!).render(
  <WalletProvider>
    <PayApp />
  </WalletProvider>
);
