# ONYXCAPITAL × Stellar

A trading and play-to-earn web app with price bets, a passkey wallet and game escrow running on **Stellar testnet**. Test coins only. No real money.

## 🚀 Live demo

**Demo videos**

- [Demo video 1](https://youtu.be/X_4KqYM4yLQ)
- [Demo video 2](https://youtu.be/pBdv0el4tHU)
- [Demo video 3](https://youtu.be/PYTdpxNRWOc)

| Demo | Link |
|---|---|
| **Stellar Bets** | https://onyxcapitalog.netlify.app/stellar-bets.html |
| **Pay** | https://onyxcapitalog.netlify.app/pay.html |
| Full app | https://onyxcapitalog.netlify.app |

**On-chain proof:** [bet_market](https://stellar.expert/explorer/testnet/contract/CCRO7BSGCBT7G3ODTT4BA6XVEBIEWRHIBDK5GANQSXBMZXZRCQLU5YFN) · [price_guard](https://stellar.expert/explorer/testnet/contract/CCYOHRCMHA2U3UTTSIKRP6LWRNYYRKJIWUADIMIOXSNEDOCADMOUJXYT) · [skill_escrow](https://stellar.expert/explorer/testnet/contract/CDAHMHINJ7MHKTGCJ2DOM43HDY36J7GFJQEFTWW7PFXYGQ2FZHAASVDN) · [game_bank](https://stellar.expert/explorer/testnet/contract/CAGZQ2P6DQ54DODQ5OJWFBYSTW7EAKFN4EHH4FAARNMIJL6KYMKC333Q)

**Deployment transactions**

- https://stellar.expert/explorer/testnet/tx/b6eafc08eb7b7ba8a28e9b181ef052a38def7e3c12b96366024b75836431cb4d
- https://stellar.expert/explorer/testnet/tx/7b8ec983fcf1abc40bb3fa64de0afaf416e161979089fbfbb1f4316e976da0c2
- https://stellar.expert/explorer/testnet/tx/94ddf083d00c8f2c8ea1d17ad58a565a99d81581aba40e3bfd1f9819b2d3f276
- https://stellar.expert/explorer/testnet/tx/6d46fcfbcd9437af16bbc5b4a8731c9111cd05a5016ff86316aae12a2f881a6f
- https://stellar.expert/explorer/testnet/tx/a228d692925b5975058b0bb04f3665e7725f28ddd077005a0cb8b542784c3b40
- https://stellar.expert/explorer/testnet/tx/c1422d5b8b465fd13e85bd158db24ab00ceebe9c01ac949364adf057c0863a04
- https://stellar.expert/explorer/testnet/tx/31ed28037f74863ee0fca37424ef78d15d4626f7a25fc69ade3eb2073765dca8
- https://stellar.expert/explorer/testnet/tx/095fde6176e5978bc98de47afd8342aeeab21a3b91d74da43988d1649f2a8017

## 🧪 Test it in a few minutes

**Make a bet**

1. Open **Stellar Bets**, choose a username and tap **Sign up**. Approve the passkey.
2. Tap **Get test funds**.
3. Tap **Get price**, then enter a target price, a stake (e.g. 100) and an end time (e.g. 10 minutes). Create the bet.
4. In a private window or on a second device, sign up as another user, get funds and tap **Join (bet below)**.
5. After the end time, tap **Settle**. The contract pays the winner.

**Send and request money**

1. Open **Pay** and log in.
2. Under **Send**, enter a receiver address and amount.
3. Under **Payment request**, enter an amount and note, then tap **Copy link**.

## The problem

Two friends who want to bet on a coin price have to trust whoever holds the money and whoever says what the price was. Most new users also give up at seed phrases and gas fees.

## What we built

- **Price bets held by a contract.** Both stakes are locked on-chain. The winner is decided by a price read on-chain.
- **A price guard.** It takes the median of fresh oracle prices and fails on stale, missing or far-off prices instead of paying out wrong.
- **Passkey wallet.** Sign up with your phone or laptop unlock. No seed phrase.
- **No gas to manage.** A relayer pays the fees. Its API key stays on the server.
- **Pay page.** Send, receive and request test XLM.
- **Game contracts.** An escrow for skill matches and a game bank for repeated rounds.

**Who it is for:** new crypto users, especially in Nigeria and across Africa, who want to try on-chain features without setting up a wallet first.

## The whole ONYXCAPITAL project

| Part | What it does | In this repo |
|---|---|---|
| Stellar Bets and Pay | Price bets and test XLM payments | Yes |
| Soroban contracts | Price guard, bet market, price feed, escrow, game bank | Yes |
| Relayer and game judge servers | Sponsor fees, judge live rounds | Yes |
| Paper trading terminal | Live market data, paper orders, Trade Guard risk checks, share cards | No |
| Games hub | Browser games with demo coins | No |
| Chat and Zeal AI | Community chat and an AI helper | No |

## Why the full ONYXCAPITAL `index.html` is not here

`index.html` is the main ONYXCAPITAL app. It is one very large file that holds the trading terminal, games, chat and accounts, most of which is separate from the Stellar work. This repo is kept to the Stellar integration so judges can review it directly, and so unrelated private product code is not published.

The integration does not depend on hidden logic. The main app opens `stellar-bets.html` and `pay.html` (both included) in full-screen frames from two buttons. The exact lines that do this are copied into [docs/INDEX-INTEGRATION.md](docs/INDEX-INTEGRATION.md). You can see it working on the live site.

## How it works

```
Browser (React) ── passkey signs ──> relayer proxy ──> OpenZeppelin Channels ──> Stellar testnet
                                                                                   │
price feeder ──> 3 price_feed contracts ──> price_guard ──> bet_market <───────────┘
```

1. A creator picks a coin, target price, stake and deadline. `create_bet` locks the stake. The creator wins if the price is **at or above** the target.
2. A second player calls `join`, locks the same stake and takes **below**.
3. After the deadline anyone can call `settle`. `bet_market` asks `price_guard` for the price and pays both stakes to the winner.
4. `cancel` returns the stake if nobody joined. `refund` returns both stakes if a matched bet is not settled within 7 days of its deadline.

The price guard needs at least **2** prices no older than **1 hour**, and every accepted price must be within **5%** of the median (settings in `deploy-multi.ps1`).

## Contracts on testnet

| Contract | ID |
|---|---|
| price_guard | `CCYOHRCMHA2U3UTTSIKRP6LWRNYYRKJIWUADIMIOXSNEDOCADMOUJXYT` |
| bet_market | `CCRO7BSGCBT7G3ODTT4BA6XVEBIEWRHIBDK5GANQSXBMZXZRCQLU5YFN` |
| price_feed 1 | `CD5NCVY2AUT5WUWYRGHODLA7LXHZTIIW73F3MURCZ6G6UVNHNQZ3GM56` |
| price_feed 2 | `CB4ULA6SMHDEEOXNMSJ3OU2ONXXLGRUDRQGPVKQNUUCQSKU2MLWAQ3YU` |
| price_feed 3 | `CD2PDWERJOWOB3LGS7XFMSEVPOFJEGAMZZ6KUQB7MCHDPRGKRC4NEJ3T` |
| skill_escrow | `CDAHMHINJ7MHKTGCJ2DOM43HDY36J7GFJQEFTWW7PFXYGQ2FZHAASVDN` |
| game_bank | `CAGZQ2P6DQ54DODQ5OJWFBYSTW7EAKFN4EHH4FAARNMIJL6KYMKC333Q` |
| Stake token (test XLM) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |

## Repo layout

- `contracts/` Soroban contracts (Rust) with tests
- `stellar/` React and TypeScript source for Stellar Bets, Pay and the vault wallet
- `assets/` built scripts, styles and public settings
- `server/` relayer proxy and game judge servers
- `netlify/` the relayer function used by the live site
- `price-feeder-multi.js` pushes market prices to the three feeds
- `deploy-multi.ps1` deploys the price feeds, guard and market

## How to run

**Fastest:** open the live site.

**Locally** (Node 22 or newer):

```bash
npm install
node dev-server.js
```

Open http://localhost:3000/stellar-bets.html. The page loads with the built scripts. To send transactions you also need a free testnet relayer key from https://channels.openzeppelin.com/testnet/gen:

```powershell
$env:RELAYER_BASE_URL="https://channels.openzeppelin.com/testnet"
$env:RELAYER_API_KEY="your-testnet-key"
node dev-server.js
```

**Contracts** (Rust and Stellar CLI):

```bash
cargo test
stellar contract build
```

**Rebuild the front end:** run `make-bindings.ps1`, then `cd stellar && npm install && npm run build && npm run build:pay`.

**Settle bets on your own copy:** keep `node price-feeder-multi.js` running. It needs the feed admin account, so deploy your own contracts with `deploy-multi.ps1` first.

## Environment variables (no secrets in the repo)

| Name | Used by |
|---|---|
| `RELAYER_API_KEY`, `RELAYER_BASE_URL` | relayer proxy |
| `JUDGE_SECRET`, `ESCROW_ID` | `server/vault-server.js` |
| `JUDGE_SECRET`, `BANK_ID` | `server/bank-server.js` |

## What is demo, limited or unfinished

- **Testnet only.** Nothing here is audited.
- **Prices are not decentralised.** The three feeds share one admin and one feeder, so the median protects against bad sources, not against that admin.
- **The feeder must be running.** With prices older than 1 hour, settlement fails on purpose.
- **Game results rely on a judge server.** It names the winner. The escrow only allows a player in that room to be paid.
- `mock-oracle` is for demos and tests only.
- The vault live game and judge servers are experimental and need extra setup.
- The main app's trading is **paper trading**.
- Testnet is reset from time to time. If an ID stops resolving, redeploy.
