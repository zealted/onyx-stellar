# ONYXCAPITAL x Stellar (Stellar Hacks: Full Orbit)

New Stellar work, added to the site. Testnet only, test coins, no real money
(this matches the site's "live betting paused" rule).

## What is new
- `contracts/price-guard`: median of fresh oracle prices, rejects stale or far-off prices.
- `contracts/bet-market`: P2P price bet. Stakes are locked in the contract. Settled with the price guard's price.
- `contracts/mock-oracle`: testnet-only oracle for the demo.
- `stellar/`: passkey sign-up (no seed phrase), fees paid by a relayer, bet screens (React, builds to one file).
- `server/stellar-relay.js`: relayer proxy (adds the API key on the server).
- `games/stellar-bets.html`, `assets/stellar-config.js`: the new "Stellar Bets" page in the Play to Earn hub.

Changed in old files (a few lines each): `server/game-server.js` (2 lines), `play-earn-hub.html` (1 card), `render.yaml` (2 env vars).

## Steps (in order)
1. `cargo test` (all tests must pass)
2. `Set-ExecutionPolicy -Scope Process Bypass`, then `.\deploy.ps1`  -> makes `onyx-deployed-ids.txt` and `onyx-deploy-log.txt`
3. `.\make-bindings.ps1`  -> makes `stellar\packages\price_guard` and `stellar\packages\bet_market`
4. Fill `assets/stellar-config.js` (IDs from step 2, plus the 3 testnet values from the Stellar passkey tutorial's `.env.example`)
5. `cd stellar`, then `npm install`, then `npm run build`  -> makes `assets/stellar-bets.js`
6. Get a free testnet relayer key: https://channels.openzeppelin.com/testnet/gen
   Put it on the games server as `RELAYER_API_KEY` (Render dashboard). `RELAYER_BASE_URL` is already in render.yaml.
   For local testing: `set RELAYER_API_KEY=...` then `npm run games-server`.
7. Open the site, Play to Earn, "Stellar Bets".

Stand-alone test without the site: in `stellar/` fill `dev-config.js`, run `npm run dev`, with the games server running on port 8080.

## For the hackathon
Only work from Dec 14 on is scored. Submit a NEW public repo with only the new files:
`Cargo.toml`, `contracts/`, `deploy.ps1`, `make-bindings.ps1`, `stellar/`, `server/stellar-relay.js`,
`games/stellar-bets.html`, `assets/stellar-config.js`, this README. Add `.gitignore.stellar` lines to `.gitignore`.
Never commit `.env`, the relayer key, or any secret key.
