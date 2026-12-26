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
    contractId: "CAUGMUI7C4OTWBNSTKY4UEOAYUR4GM2ZUYFH6XKQRNUJRFBH2V4EAI7G",
  }
} as const

export type Asset = {tag: "Stellar", values: readonly [string]} | {tag: "Other", values: readonly [string]};

export const Errors = {
  1: {message:"AlreadyInit"},
  2: {message:"NotInit"},
  3: {message:"BadConfig"},
  4: {message:"NotEnoughSources"},
  5: {message:"PriceDeviation"}
}


export interface Config {
  max_age: u64;
  max_dev_bps: u32;
  min_sources: u32;
  oracles: Array<string>;
}

export interface Client {
  /**
   * Construct and simulate a init transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  init: ({admin, oracles, max_age, max_dev_bps, min_sources}: {admin: string, oracles: Array<string>, max_age: u64, max_dev_bps: u32, min_sources: u32}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  config: (options?: MethodOptions) => Promise<AssembledTransaction<Config>>

  /**
   * Construct and simulate a get_price transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Safe price: median of fresh oracle prices.
   * Fails if too few sources, or any source is too far from the median.
   */
  get_price: ({asset}: {asset: Asset}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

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
      new ContractSpec([ "AAAAAgAAAAAAAAAAAAAABUFzc2V0AAAAAAAAAgAAAAEAAAAAAAAAB1N0ZWxsYXIAAAAAAQAAABMAAAABAAAAAAAAAAVPdGhlcgAAAAAAAAEAAAAR",
        "AAAABAAAAAAAAAAAAAAABUVycm9yAAAAAAAABQAAAAAAAAALQWxyZWFkeUluaXQAAAAAAQAAAAAAAAAHTm90SW5pdAAAAAACAAAAAAAAAAlCYWRDb25maWcAAAAAAAADAAAAAAAAABBOb3RFbm91Z2hTb3VyY2VzAAAABAAAAAAAAAAOUHJpY2VEZXZpYXRpb24AAAAAAAU=",
        "AAAAAQAAAAAAAAAAAAAABkNvbmZpZwAAAAAABAAAAAAAAAAHbWF4X2FnZQAAAAAGAAAAAAAAAAttYXhfZGV2X2JwcwAAAAAEAAAAAAAAAAttaW5fc291cmNlcwAAAAAEAAAAAAAAAAdvcmFjbGVzAAAAA+oAAAAT",
        "AAAAAAAAAAAAAAAEaW5pdAAAAAUAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAHb3JhY2xlcwAAAAPqAAAAEwAAAAAAAAAHbWF4X2FnZQAAAAAGAAAAAAAAAAttYXhfZGV2X2JwcwAAAAAEAAAAAAAAAAttaW5fc291cmNlcwAAAAAEAAAAAA==",
        "AAAAAAAAAAAAAAAGY29uZmlnAAAAAAAAAAAAAQAAB9AAAAAGQ29uZmlnAAA=",
        "AAAAAAAAAG5TYWZlIHByaWNlOiBtZWRpYW4gb2YgZnJlc2ggb3JhY2xlIHByaWNlcy4KRmFpbHMgaWYgdG9vIGZldyBzb3VyY2VzLCBvciBhbnkgc291cmNlIGlzIHRvbyBmYXIgZnJvbSB0aGUgbWVkaWFuLgAAAAAACWdldF9wcmljZQAAAAAAAAEAAAAAAAAABWFzc2V0AAAAAAAH0AAAAAVBc3NldAAAAAAAAAEAAAAL" ]),
      options
    )
  }
  public readonly fromJSON = {
    init: this.txFromJSON<null>,
        config: this.txFromJSON<Config>,
        get_price: this.txFromJSON<i128>
  }
}