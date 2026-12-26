// Passkey smart account (no seed phrase, fees sponsored by the relayer).
// Adapted from the Stellar "Setup Passkeys" tutorial (SvelteKit -> Vite/React).
import { Server, Api } from "@stellar/stellar-sdk/rpc";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  TransactionBuilder,
  scValToNative,
} from "@stellar/stellar-sdk";
import {
  SmartAccountKit,
  IndexedDBStorage,
  WalletAmbiguousError,
  WalletCodeNotAcceptedError,
  WalletOwnershipError,
  WalletProvenanceError,
} from "smart-account-kit";

import { CFG } from "../config";

const RPC_URL = CFG.rpcUrl;
const PASSPHRASE = CFG.networkPassphrase;
const NATIVE_TOKEN = CFG.nativeToken;
const inBrowser = typeof window !== "undefined";

export const rpc = new Server(RPC_URL);

export const account = new SmartAccountKit({
  rpcUrl: RPC_URL,
  networkPassphrase: PASSPHRASE,
  accountWasmHash: CFG.accountWasmHash,
  webauthnVerifierAddress: CFG.webauthnVerifier,
  // Our games server (/api/send) adds the relayer API key. The key never reaches the browser.
  relayerUrl: CFG.relayerUrl,
  storage: inBrowser ? new IndexedDBStorage() : undefined,
  rpName: "ONYXCAPITAL",
  timeoutInSeconds: 30,
});

/** Native XLM balance in stroops. Simulation only: free, no signature. */
export async function getNativeBalance(address: string): Promise<bigint> {
  const tx = new TransactionBuilder(
    new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0"),
    { fee: BASE_FEE, networkPassphrase: PASSPHRASE }
  )
    .addOperation(new Contract(NATIVE_TOKEN).call("balance", new Address(address).toScVal()))
    .setTimeout(30)
    .build();

  const sim = await rpc.simulateTransaction(tx);
  if (!Api.isSimulationSuccess(sim) || !sim.result) throw new Error("Unable to read balance");
  return scValToNative(sim.result.retval) as bigint;
}

/** True when the user just closed the passkey prompt (not a real error). */
export function userDismissedPasskey(err: unknown): boolean {
  const names = ["NotAllowedError", "AbortError"];
  const n = (err as { name?: string } | null)?.name;
  if (n && names.includes(n)) return true;
  const c = (err as { cause?: { name?: string } } | null)?.cause?.name;
  return !!c && names.includes(c);
}

/** Friendly text for the kit's fail-closed connection errors, or null. */
export function describeConnectionError(err: unknown): { title: string; description: string } | null {
  if (err instanceof WalletAmbiguousError)
    return { title: "More than one wallet", description: "This passkey is registered to several smart accounts. Try the passkey you created here." };
  if (err instanceof WalletOwnershipError)
    return { title: "Passkey not recognized", description: "This passkey is not a live signer on that account. Use the passkey from sign up." };
  if (err instanceof WalletProvenanceError)
    return { title: "Couldn't verify this wallet", description: "If you just signed up, the indexer may still be catching up. Wait a moment and try again." };
  if (err instanceof WalletCodeNotAcceptedError)
    return { title: "Unsupported wallet", description: "That account runs contract code this app does not accept." };
  return null;
}
