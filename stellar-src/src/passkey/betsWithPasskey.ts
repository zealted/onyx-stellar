// Bet market + price guard calls, signed with the user's passkey (no fees for the user).
// Needs the generated bindings in ./packages (run make-bindings.ps1 after deploy).
import { Soroban } from "@stellar/stellar-sdk";
import { Api } from "@stellar/stellar-sdk/rpc";
import { Client as BetClient } from "../../packages/bet_market";
import { Client as GuardClient } from "../../packages/price_guard";
import { account, rpc } from "./smartAccountClient";

import { CFG } from "../config";

const clientOpts = { rpcUrl: CFG.rpcUrl, networkPassphrase: CFG.networkPassphrase };

export const PRICE_DECIMALS = 7; // must match your oracles
export const TOKEN_DECIMALS = 7;

const bet = new BetClient({ ...clientOpts, contractId: CFG.betMarketId });
const guard = new GuardClient({ ...clientOpts, contractId: CFG.priceGuardId });
const STAKE_TOKEN = CFG.stakeToken;

// Rust enum Asset::Other(Symbol) in generated TypeScript
const assetOther = (name: string): any => ({ tag: "Other", values: [name] });

export type BetStatus = "Open" | "Matched" | "Settled" | "Cancelled";
export interface BetView {
  id: number;
  creator: string;
  opponent?: string;
  target: string; // human units
  stake: string; // human units
  deadline: number; // unix seconds
  status: BetStatus;
}

/** Sign with the passkey, submit through the relayer, then read the result by hash. */
async function send(at: any) {
  const result: any = await account.signAndSubmit(at);
  // The kit reports a failed transaction in the result. try/catch alone will NOT catch it.
  if (!result.success) throw result.error;
  const res: any = await rpc.pollTransaction(result.hash);
  if (res.status !== Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${result.hash} failed`);
  }
  return { hash: result.hash as string, returnValue: res.returnValue };
}

// ---------- price guard (read only, no signing) ----------
// Unwraps a contract result into a plain number, or shows what came back.
function unwrapResult(r: any): any {
  if (r && typeof r === "object") {
    if (typeof r.isOk === "function") {
      if (r.isOk()) return unwrapResult(r.unwrap());
      throw new Error("Price guard refused the price (oracles stale, too few, or too far apart)");
    }
    if ("value" in r) return unwrapResult(r.value);
    if ("ok" in r) return unwrapResult(r.ok);
  }
  return r;
}

export async function getSafePrice(symbol: string): Promise<string> {
  const { result: rawResult }: any = await guard.get_price({ asset: assetOther(symbol) });
  const result: any = unwrapResult(rawResult);
  if (typeof result === "object") {
    throw new Error("Unexpected price format: " + JSON.stringify(result, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
  }
  // Throws on purpose if oracles are stale, too few, or too far apart.
  return Soroban.formatTokenAmount(result.toString(), PRICE_DECIMALS);
}

// ---------- bet market ----------
export async function createBet(
  creator: string,
  symbol: string,
  targetHuman: string,
  stakeHuman: string,
  deadlineUnixSec: number
) {
  let stage = "preparing the bet (simulating the contract call)";
  try {
    const at = await bet.create_bet({
    creator,
    token: STAKE_TOKEN,
    asset: assetOther(symbol),
    target: BigInt(Soroban.parseTokenAmount(targetHuman, PRICE_DECIMALS)),
    stake: BigInt(Soroban.parseTokenAmount(stakeHuman, TOKEN_DECIMALS)),
    deadline: BigInt(deadlineUnixSec),
  });
    stage = "signing with the passkey and sending";
    const { hash, returnValue } = await send(at);
    stage = "reading the new bet id";
    return { hash, id: returnValue ? returnValue.u32() : undefined };
  } catch (e: any) {
    console.error("createBet failed while " + stage, e);
    throw new Error("createBet failed while " + stage + ": " + (e?.message ?? String(e)));
  }
}

export const joinBet = async (opponent: string, id: number) => send(await bet.join({ id, opponent }));
export const cancelBet = async (id: number) => send(await bet.cancel({ id }));
export const settleBet = async (id: number) => send(await bet.settle({ id }));
export const refundBet = async (id: number) => send(await bet.refund({ id }));

export async function listBets(): Promise<BetView[]> {
  const { result: n }: any = await bet.count();
  const count = Number(n);
  const out: BetView[] = [];
  for (let id = Math.max(0, count - 20); id < count; id++) {
    const { result: b }: any = await bet.get_bet({ id });
    out.push({
      id,
      creator: b.creator,
      opponent: b.opponent ?? undefined,
      target: Soroban.formatTokenAmount(b.target.toString(), PRICE_DECIMALS),
      stake: Soroban.formatTokenAmount(b.stake.toString(), TOKEN_DECIMALS),
      deadline: Number(b.deadline),
      status: (b.status?.tag ?? b.status) as BetStatus,
    });
  }
  return out.reverse();
}
