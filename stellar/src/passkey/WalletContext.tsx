import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from "react";
import { Soroban } from "@stellar/stellar-sdk";
import {
  account,
  getNativeBalance,
  userDismissedPasskey,
  describeConnectionError,
} from "./smartAccountClient";

import { CFG } from "../config";

const NATIVE = CFG.nativeToken;

// Subscribe to the kit's events ONCE, outside React.
let currentAddress: string | null = null;
const listeners = new Set<(a: string | null) => void>();
const publish = (a: string | null) => {
  currentAddress = a;
  listeners.forEach((l) => l(a));
};
account.events.on("walletConnected", ({ contractId }: { contractId: string }) => publish(contractId));
account.events.on("walletDisconnected", () => publish(null));

interface WalletCtx {
  address: string | null;
  balance: string; // XLM, exact decimal string
  busy: boolean;
  message: string;
  signUp: (username: string) => Promise<void>;
  logIn: () => Promise<void>;
  logOut: () => Promise<void>;
  fund: () => Promise<void>;
  refreshBalance: () => Promise<void>;
}

const Ctx = createContext<WalletCtx | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(currentAddress);
  const [balance, setBalance] = useState("0");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    listeners.add(setAddress);
    return () => { listeners.delete(setAddress); };
  }, []);

  // Restore a returning user silently (no passkey prompt without prompt: true).
  useEffect(() => {
    account.connectWallet().catch((e: unknown) => console.warn("[connect] silent reconnect failed:", e));
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!currentAddress) return;
    try {
      const stroops = await getNativeBalance(currentAddress);
      setBalance(Soroban.formatTokenAmount(stroops.toString(), 7));
    } catch (e) {
      console.error("[balance]", e);
    }
  }, []);

  useEffect(() => {
    if (address) refreshBalance();
    else setBalance("0");
  }, [address, refreshBalance]);

  // Tell the "Bet with" switch who is signed in, and remember it for other pages.
  useEffect(() => {
    const s = address ? { address, balance, symbol: "XLM" } : null;
    try { (window as any).OnyxMode?.setStellarStatus(s); } catch { /* switch not loaded */ }
    try { if (s) localStorage.setItem("onyx_stellar_status", JSON.stringify(s)); else localStorage.removeItem("onyx_stellar_status"); } catch { /* storage blocked */ }
  }, [address, balance]);

  const guard = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (err) {
      if (userDismissedPasskey(err)) return; // closed the prompt, not an error
      const friendly = describeConnectionError(err);
      setMessage(friendly ? `${friendly.title}: ${friendly.description}` : "Something went wrong. Please try again.");
      console.error(err);
    } finally {
      setBusy(false);
    }
  }, []);

  const signUp = (username: string) =>
    guard(async () => {
      const { fundResult, submitResult }: any = await account.createWallet("ONYXCAPITAL", username, {
        autoSubmit: true, // deploy the smart account through the relayer
        autoFund: true, // top up with testnet XLM
        nativeTokenContract: NATIVE,
      });
      // A failed deploy is fatal. A failed top-up is not (use the Fund button).
      if (!submitResult?.success) throw submitResult?.error ?? new Error("failed to deploy smart account");
      if (fundResult && !fundResult.success) console.warn("[fund]", fundResult.error);
    });

  const logIn = () => guard(() => account.connectWallet({ prompt: true }));
  const logOut = () => guard(() => account.disconnect());

  const fund = () =>
    guard(async () => {
      const result: any = await account.fundWallet(NATIVE);
      if (!result.success) throw result.error; // kit reports failures in the result, not by throwing
      await refreshBalance();
    });

  return (
    <Ctx.Provider value={{ address, balance, busy, message, signUp, logIn, logOut, fund, refreshBalance }}>
      {children}
    </Ctx.Provider>
  );
}

export function useWallet(): WalletCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet must be used inside <WalletProvider>");
  return v;
}
