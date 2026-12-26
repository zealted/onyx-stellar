// Payments received in XLM, read from the network. The RPC only keeps a few days of events.
import { Address, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { CFG } from "../config";

export type Incoming = { hash: string; from: string; amount: string; at: number };

export async function loadIncoming(addr: string): Promise<Incoming[]> {
  const server = new rpc.Server(CFG.rpcUrl);
  const { latestLedger, oldestLedger } = (await server.getHealth()) as any;
  const sym = xdr.ScVal.scvSymbol("transfer").toXDR("base64");
  const to = new Address(addr).toScVal().toXDR("base64");
  const filters: any = [{ type: "contract", contractIds: [CFG.nativeToken], topics: [[sym, "*", to, "*"]] }];
  let req: any = { filters, limit: 100, startLedger: Math.max(oldestLedger + 10, latestLedger - 120000) };
  const out: Incoming[] = [];
  for (let page = 0; page < 20; page++) {
    const res: any = await server.getEvents(req);
    for (const ev of res.events) {
      const v: any = scValToNative(ev.value);
      const stroops = BigInt(typeof v === "object" ? v.amount : v);
      const frac = (stroops % 10000000n).toString().padStart(7, "0").replace(/0+$/, "");
      out.push({
        hash: ev.txHash,
        from: String(scValToNative(ev.topic[1])),
        amount: (stroops / 10000000n).toString() + (frac ? "." + frac : ""),
        at: Date.parse(ev.ledgerClosedAt),
      });
    }
    // each request only scans part of the range, so follow the cursor until it reaches the newest ledger
    const reached = res.cursor ? Number(BigInt(res.cursor.split("-")[0]) >> 32n) : latestLedger;
    if (reached >= latestLedger - 1) break;
    req = { filters, limit: 100, cursor: res.cursor };
  }
  return out.reverse().slice(0, 30);
}
