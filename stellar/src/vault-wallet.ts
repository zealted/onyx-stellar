// Passkey wallet bridge for games/vault-live.html (testnet)
import { contract, scValToNative, Keypair } from "@stellar/stellar-sdk";
import { Api } from "@stellar/stellar-sdk/rpc";
import { account, rpc, getNativeBalance } from "./passkey/smartAccountClient";
import { CFG } from "./config";

const ESCROW = "CDAHMHINJ7MHKTGCJ2DOM43HDY36J7GFJQEFTWW7PFXYGQ2FZHAASVDN";
const escrow = () => contract.Client.from({ contractId: ESCROW, rpcUrl: CFG.rpcUrl, networkPassphrase: CFG.networkPassphrase }) as Promise<any>;

async function send(at: any) {
  const r: any = await account.signAndSubmit(at);
  if (!r.success) throw r.error;
  const res: any = await rpc.pollTransaction(r.hash);
  if (res.status !== Api.GetTransactionStatus.SUCCESS) throw new Error("Transaction failed: " + r.hash);
  return { hash: r.hash as string, value: res.returnValue };
}

(window as any).OnyxVaultWallet = {
  async connect() { const r: any = await account.connectWallet({ prompt: true }); return r.contractId as string; },
  async balance(a: string) { return Number(await getNativeBalance(a)) / 1e7; },
  async open(creator: string, xlm: number, size: number) {
    const r = await send(await (await escrow()).open({ creator, stake: BigInt(xlm) * 10000000n, size }));
    return { hash: r.hash, id: Number(scValToNative(r.value)) };
  },
  async join(player: string, id: number) { return send(await (await escrow()).join({ id, player })); },
};

const BANK = "CAGZQ2P6DQ54DODQ5OJWFBYSTW7EAKFN4EHH4FAARNMIJL6KYMKC333Q";
const bank = () => contract.Client.from({ contractId: BANK, rpcUrl: CFG.rpcUrl, networkPassphrase: CFG.networkPassphrase }) as Promise<any>;
const units = (x: number) => BigInt(x) * 10000000n;
function session(a: string) {
  const k = "onyx_session_" + a;
  let s = localStorage.getItem(k);
  if (!s) { s = Keypair.random().secret(); localStorage.setItem(k, s); }
  return Keypair.fromSecret(s);
}
Object.assign((window as any).OnyxVaultWallet, {
  async deposit(player: string, xlm: number) {
    return send(await (await bank()).deposit({ player, amount: units(xlm), max_stake: units(100), session: session(player).rawPublicKey() }));
  },
  async withdraw(player: string, xlm: number) { return send(await (await bank()).withdraw({ player, amount: units(xlm) })); },
  async bankBalance(player: string) {
    try { return Number((await (await bank()).account({ player })).result.balance) / 1e7; } catch { return 0; }
  },
  sign(a: string, text: string) { return btoa(String.fromCharCode(...session(a).sign(new TextEncoder().encode(text) as any))); },
});
