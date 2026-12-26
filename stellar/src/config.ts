// All settings are PUBLIC values. They come from window.STELLAR_CFG (assets/stellar-config.js)
// so you can change them without rebuilding. Never put the relayer API key here.
const w: any = typeof window !== "undefined" ? window : {};
const c: any = w.STELLAR_CFG ?? {};
const e: any = (import.meta as any).env ?? {};
const pick = (k: string): string => (c[k] ?? e["VITE_" + k] ?? "") as string;

// The games server (server/game-server.js) hosts the relayer proxy at /api/send.
const gamesHttp = w.ONYX_GAMES_SERVER
  ? String(w.ONYX_GAMES_SERVER).replace(/^ws/, "http").replace(/\/ws\/?$/, "")
  : "";

export const CFG = {
  rpcUrl: pick("STELLAR_RPC_URL") || "https://soroban-testnet.stellar.org",
  networkPassphrase: pick("STELLAR_NETWORK_PASSPHRASE") || "Test SDF Network ; September 2015",
  accountWasmHash: pick("ACCOUNT_WASM_HASH"),
  webauthnVerifier: pick("WEBAUTHN_VERIFIER_ADDRESS"),
  nativeToken: pick("NATIVE_TOKEN_CONTRACT"),
  priceGuardId: pick("PRICE_GUARD_ID"),
  betMarketId: pick("BET_MARKET_ID"),
  stakeToken: pick("STAKE_TOKEN_ID") || pick("NATIVE_TOKEN_CONTRACT"),
  relayerUrl: pick("RELAYER_URL") || (gamesHttp ? gamesHttp + "/api/send" : "/api/send"),
};
