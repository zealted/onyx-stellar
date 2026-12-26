// Passkey wallet bridge for games/vault-live.html (testnet)
import { contract, scValToNative } from "@stellar/stellar-sdk";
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
