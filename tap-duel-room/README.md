# Tap Duel Room (2-20 players, 0G Galileo testnet)

Pieces: `contracts/SkillEscrow.sol` (your v3, unchanged) + `server/server.js` (game server) + `client/tap-duel-room.html`.

## Run the tests (local chain, real server, real websockets, 20-player room)
    npm install && npm test

## Go live on testnet
1. Get testnet 0G for 2+ wallets: https://faucet.0g.ai (0.1 per wallet per day)
2. Deploy:  `DEPLOYER_KEY=0x.. SIGNER_KEY=0x.. npm run deploy`   -> prints the escrow address (also written to deployment.json)
   Stake limits are set to 0.001-0.05 0G on deploy (faucet is small). Change with MIN_STAKE / MAX_STAKE.
3. Host the server (Render/Railway/Fly, needs websockets + wss): copy `server/.env.example`, set ESCROW_ADDRESS + SIGNER_KEY, `npm start`.
   Fund the signer address with a little 0G: it pays the settle() gas.
4. In `client/tap-duel-room.html` set `CFG.escrow` and `CFG.ws`, then copy the file to `site/games/`. It loads `../vendor/ethers-6.13.4.umd.js`.
5. Test with 2-5 wallets in different browser profiles.

## How a round goes
create room (2-20, stake) -> others join -> room locks when full -> server adopts it -> players sign a challenge to prove their wallet ->
3s countdown, 30s of tapping (server clock, max 14 taps/s) -> most taps wins; tie or no taps = draw = full refund ->
server signs the result and calls settle(); the signature is also sent to players so any of them can submit it.
Safety nets: players who never connect forfeit (fewer than 2 connected = draw), `refundStuck` after 45 min, `leaveRoom` while filling.

## Known limits (testnet stage)
- The server picks the winner: a trust model. Keep the signer key private and test with no-value tokens only.
- Tap counts come from clients; the server caps the rate but cannot prove a human tapped. Fine for a testnet; auto-clickers at 14/s are indistinguishable from fast humans.
- If the server restarts mid-game that game is not resumed; players wait 45 min for `refundStuck`.
- Not run in a real browser/wallet yet (the client was syntax-checked only). Server + contract are covered by `npm test`.
- Legal: no real stakes until a Nigerian lawyer and the contract audit are done.
