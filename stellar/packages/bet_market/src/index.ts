import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}


export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CCOADUCBBBPVSVW2Q32J3YSC6YVFVX5I6TSDZ5A66FRVJEEE6LYNT2PH",
  }
} as const


export interface Bet {
  asset: Asset;
  creator: string;
  deadline: u64;
  opponent: Option<string>;
  stake: i128;
  status: Status;
  target: i128;
  token: string;
}

export type Asset = {tag: "Stellar", values: readonly [string]} | {tag: "Other", values: readonly [string]};

export const Errors = {
  1: {message:"AlreadyInit"},
  2: {message:"NotInit"},
  3: {message:"BadInput"},
  4: {message:"NotFound"},
  5: {message:"WrongState"},
  6: {message:"TooLate"},
  7: {message:"TooEarly"},
  8: {message:"SameUser"}
}

export type Status = {tag: "Open", values: void} | {tag: "Matched", values: void} | {tag: "Settled", values: void} | {tag: "Cancelled", values: void};

export interface Client {
  /**
   * Construct and simulate a init transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  init: ({guard}: {guard: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a join transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Opponent matches the stake and bets the price will be BELOW target.
   */
  join: ({id, opponent}: {id: u32, opponent: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a count transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  count: (options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a cancel transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Creator takes the stake back if nobody joined.
   */
  cancel: ({id}: {id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a refund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Safety exit: if nobody settled for 7 days after the deadline, give both stakes back.
   */
  refund: ({id}: {id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a settle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * After the deadline, anyone can settle. The price comes from the price guard,
   * so a stale or manipulated price makes this call fail instead of paying wrong.
   */
  settle: ({id}: {id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a get_bet transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get_bet: ({id}: {id: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Bet>>

  /**
   * Construct and simulate a create_bet transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Creator locks a stake and bets the price will be >= target at the deadline.
   */
  create_bet: ({creator, token, asset, target, stake, deadline}: {creator: string, token: string, asset: Asset, target: i128, stake: i128, deadline: u64}, options?: MethodOptions) => Promise<AssembledTransaction<u32>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(null, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAAA0JldAAAAAAIAAAAAAAAAAVhc3NldAAAAAAAB9AAAAAFQXNzZXQAAAAAAAAAAAAAB2NyZWF0b3IAAAAAEwAAAAAAAAAIZGVhZGxpbmUAAAAGAAAAAAAAAAhvcHBvbmVudAAAA+gAAAATAAAAAAAAAAVzdGFrZQAAAAAAAAsAAAAAAAAABnN0YXR1cwAAAAAH0AAAAAZTdGF0dXMAAAAAAAAAAAAGdGFyZ2V0AAAAAAALAAAAAAAAAAV0b2tlbgAAAAAAABM=",
        "AAAAAgAAAAAAAAAAAAAABUFzc2V0AAAAAAAAAgAAAAEAAAAAAAAAB1N0ZWxsYXIAAAAAAQAAABMAAAABAAAAAAAAAAVPdGhlcgAAAAAAAAEAAAAR",
        "AAAABAAAAAAAAAAAAAAABUVycm9yAAAAAAAACAAAAAAAAAALQWxyZWFkeUluaXQAAAAAAQAAAAAAAAAHTm90SW5pdAAAAAACAAAAAAAAAAhCYWRJbnB1dAAAAAMAAAAAAAAACE5vdEZvdW5kAAAABAAAAAAAAAAKV3JvbmdTdGF0ZQAAAAAABQAAAAAAAAAHVG9vTGF0ZQAAAAAGAAAAAAAAAAhUb29FYXJseQAAAAcAAAAAAAAACFNhbWVVc2VyAAAACA==",
        "AAAAAgAAAAAAAAAAAAAABlN0YXR1cwAAAAAABAAAAAAAAAAAAAAABE9wZW4AAAAAAAAAAAAAAAdNYXRjaGVkAAAAAAAAAAAAAAAAB1NldHRsZWQAAAAAAAAAAAAAAAAJQ2FuY2VsbGVkAAAA",
        "AAAAAAAAAAAAAAAEaW5pdAAAAAEAAAAAAAAABWd1YXJkAAAAAAAAEwAAAAA=",
        "AAAAAAAAAENPcHBvbmVudCBtYXRjaGVzIHRoZSBzdGFrZSBhbmQgYmV0cyB0aGUgcHJpY2Ugd2lsbCBiZSBCRUxPVyB0YXJnZXQuAAAAAARqb2luAAAAAgAAAAAAAAACaWQAAAAAAAQAAAAAAAAACG9wcG9uZW50AAAAEwAAAAA=",
        "AAAAAAAAAAAAAAAFY291bnQAAAAAAAAAAAAAAQAAAAQ=",
        "AAAAAAAAAC5DcmVhdG9yIHRha2VzIHRoZSBzdGFrZSBiYWNrIGlmIG5vYm9keSBqb2luZWQuAAAAAAAGY2FuY2VsAAAAAAABAAAAAAAAAAJpZAAAAAAABAAAAAA=",
        "AAAAAAAAAFRTYWZldHkgZXhpdDogaWYgbm9ib2R5IHNldHRsZWQgZm9yIDcgZGF5cyBhZnRlciB0aGUgZGVhZGxpbmUsIGdpdmUgYm90aCBzdGFrZXMgYmFjay4AAAAGcmVmdW5kAAAAAAABAAAAAAAAAAJpZAAAAAAABAAAAAA=",
        "AAAAAAAAAJpBZnRlciB0aGUgZGVhZGxpbmUsIGFueW9uZSBjYW4gc2V0dGxlLiBUaGUgcHJpY2UgY29tZXMgZnJvbSB0aGUgcHJpY2UgZ3VhcmQsCnNvIGEgc3RhbGUgb3IgbWFuaXB1bGF0ZWQgcHJpY2UgbWFrZXMgdGhpcyBjYWxsIGZhaWwgaW5zdGVhZCBvZiBwYXlpbmcgd3JvbmcuAAAAAAAGc2V0dGxlAAAAAAABAAAAAAAAAAJpZAAAAAAABAAAAAEAAAAT",
        "AAAAAAAAAAAAAAAHZ2V0X2JldAAAAAABAAAAAAAAAAJpZAAAAAAABAAAAAEAAAfQAAAAA0JldAA=",
        "AAAAAAAAAEtDcmVhdG9yIGxvY2tzIGEgc3Rha2UgYW5kIGJldHMgdGhlIHByaWNlIHdpbGwgYmUgPj0gdGFyZ2V0IGF0IHRoZSBkZWFkbGluZS4AAAAACmNyZWF0ZV9iZXQAAAAAAAYAAAAAAAAAB2NyZWF0b3IAAAAAEwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAVhc3NldAAAAAAAB9AAAAAFQXNzZXQAAAAAAAAAAAAABnRhcmdldAAAAAAACwAAAAAAAAAFc3Rha2UAAAAAAAALAAAAAAAAAAhkZWFkbGluZQAAAAYAAAABAAAABA==" ]),
      options
    )
  }
  public readonly fromJSON = {
    init: this.txFromJSON<null>,
        join: this.txFromJSON<null>,
        count: this.txFromJSON<u32>,
        cancel: this.txFromJSON<null>,
        refund: this.txFromJSON<null>,
        settle: this.txFromJSON<string>,
        get_bet: this.txFromJSON<Bet>,
        create_bet: this.txFromJSON<u32>
  }
}