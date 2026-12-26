# Onyx Capital: markets, passkey payments and skill games on Stellar

## After cloning: test the features here

**Live site:** https://onyxcapitalog.netlify.app

- Onyx Arena: https://onyxcapitalog.netlify.app/games/play.html
- Pay: https://onyxcapitalog.netlify.app/pay.html
- Stellar Bets: https://onyxcapitalog.netlify.app/stellar-bets.html

The main app page is not in this repository, so use the live site to test the full app.

## The idea

Most people meet crypto through prices, chats and games, not through wallets and seed phrases. Onyx Capital puts those in one mobile-first app and uses Stellar where money moves: a passkey smart wallet, XLM payments, on-chain game stakes and betting, all on **testnet**.

**Who it is for:** phone-first users who want to follow markets, practise trading, talk to other users and play for stakes without managing a seed phrase.

## Live demo

- App: https://onyxcapitalog.netlify.app
- Onyx Arena: https://onyxcapitalog.netlify.app/games/play.html
- Game server: https://onyx-bank.zealboniface2021.workers.dev

## Note for judges: main page not published

`index.html`, the main app screen (markets, trading, Zeal AI and portfolio), is deliberately left out to protect our original design, so this repository is not the complete source. Use the [live app](https://onyxcapitalog.netlify.app) to see and test those features.

## How to test

Use a phone with face, fingerprint or screen lock turned on. Everything on Stellar uses **testnet**, so no real money is involved.

### Passkey wallet
1. Open https://onyxcapitalog.netlify.app/games/play.html
2. Tap **Connect passkey wallet** and approve with your device.
3. A balance in XLM should appear.

### Onyx Arena
You need two devices, or two browsers with separate wallets.
1. Check the badge reads **Server connected**.
2. Connect a wallet on both and **Deposit** testnet XLM.
3. On the first, create a room and choose a game and stake.
4. On the second, join with the room code.
5. Play the game. The winner is paid on-chain.
6. Tap **View transaction** to check it on Stellar Expert, then try **Withdraw**.

### Pay
1. Open https://onyxcapitalog.netlify.app/pay.html
2. Connect your passkey wallet.
3. Send testnet XLM to a second wallet, by address or QR code.
4. Confirm the second wallet's balance changed.

### Stellar Bets
1. Open https://onyxcapitalog.netlify.app/stellar-bets.html
2. Connect your wallet and place a testnet bet.

### App features (live app)
- **Markets:** open the Markets tab and check prices and news.
- **Trade:** open the Trade tab, place a paper trade and set take profit and stop loss.
- **Zeal AI:** tap the robot button and ask about a coin.
- **Chat:** open the Chat tab, post an update and like a post.
- **Portfolio:** open the Portfolio tab.

## Stellar integration

### 1. Passkey smart wallet
- The wallet is a Soroban smart account (contract address), built with Smart Account Kit.
- The signer is a WebAuthn passkey, so users approve with their phone's face, fingerprint or screen lock. There is no seed phrase to type.
- New wallets are funded with testnet XLM.
- Returning users reconnect with the same passkey.

### 2. Fee-sponsored transactions
- Signed wallet transactions go to `/api/send`, a Netlify function.
- It forwards them to OpenZeppelin Relayer Channels on testnet.
- The relayer key stays on the server and is never shipped to the browser.

### 3. Pay
- Send testnet XLM from the passkey wallet.
- Pay with a QR code.

### 4. Onyx Arena (game bank contract)
Contract: `CAGZQ2P6DQ54DODQ5OJWFBYSTW7EAKFN4EHH4FAARNMIJL6KYMKC333Q`

1. **Deposit.** The player moves XLM into the game bank and registers a browser session key, with a limit of 100 XLM per round.
2. **Sign in.** The session key signs a one-time message from the server, so there is no passkey prompt every round.
3. **Create or join a room.** Stakes are 10, 50 or 100 XLM. Rooms are public or private with a share code.
4. **Lock.** When the room is full, the server calls `lock` and every stake is locked on-chain.
5. **Play.** Moves travel over WebSocket. The server enforces the rules and time limits.
6. **Settle.** The server calls `settle`. The winner is paid, and a tie returns the stakes.
7. **Verify.** The player gets a Stellar Expert link to the transaction.
8. **Withdraw** the game balance back to the wallet.

### 5. Room escrow
Contract: `CDAHMHINJ7MHKTGCJ2DOM43HDY36J7GFJQEFTWW7PFXYGQ2FZHAASVDN`

A player opens a room with a stake and size (`open`), and others deposit to join it (`join`).

### 6. Stellar Bets
Betting with the passkey wallet, using bet market and price guard contracts.

### Trust model
The game server is the judge. It draws the random results and names the winner, so players trust its key. Randomness is generated on the server, not on-chain. This is testnet only.

## Games

| Game | How it is decided |
|---|---|
| Vault Run | Jump pad by pad; cash out after row 2; highest cashed score wins |
| Tap Duel / Tap Tournament | Most taps in the time limit |
| Coin Flip | Room creator is heads, rival is tails |
| Dice Duel | Highest two-dice total |
| Rock Paper Scissors | Secret picks, then reveal |
| Number Guess | Closest to a number from 1 to 100 |
| Limbo, Plinko, Spin Battle | Highest result |
| Reaction Duel | First press after GO |
| Mines, HiLo Streak | Most progress without busting |
| Blackjack Duel | Closest to 21 |
| Jackpot Draw, Color Pool | Random draw |
| Memory Duel | Most correct digits |
| Last Man Standing | Most rounds survived |
| Penalty Shootout | Most goals from five shots |
| Piano, Aether Cipher Arena | Most correct presses |
| Aviator | Best cash-out before the crash |

## The rest of the app

These features are not on-chain. They are what brings users to the Stellar wallet and games.

### Markets
- Live prices, price ticker, all-coins page and market heatmap.
- Crypto calculator.
- Market news, ETF data and sentiment, with fallback data sources.
- Video feeds.
- Price reminders sent by email.

### Trade (paper trading, simulated funds)
- Live candle chart with indicators, crosshair, trendline, ray, Fibonacci and long/short boxes.
- Take profit, stop loss and leverage.
- Position sizing and margin figures.
- History, analysis, journal, positions, recent trades, funding, market intel and education.

### Zeal AI
- Chat assistant with voice replies.
- Reviews positions and journal, explains coins and reads market sentiment.
- Opens paper trades from chat, such as "buy 2 sol".

### Social
- For You and Following feeds.
- Posts with images and GIFs, likes, reposts, replies, bookmarks, follows, search, notifications and messages.

### Accounts and security
- Email login codes, Google, Apple, X or wallet sign-in, and guest mode.
- Two-factor authentication with an authenticator app.
- Cyber Desk security tools.

### 0G (separate from Stellar)
- A 0G spot trading screen and bridge link.

## Architecture

```
Browser (phone)
  |-- passkey --> Smart account (Stellar testnet)
  |-- /api/send --> Netlify function --> OpenZeppelin relayer --> Stellar
  |-- WebSocket --> Game server --> Soroban RPC --> game contracts
  |-- Supabase (accounts, social)
```

| Path | Contents |
|---|---|
| `index.html` | Not published; use the live app |
| `chat-frame.html` | Not published; test chat on https://onyxcapitalog.netlify.app |
| `games/` | Arena and game pages |
| `assets/`, `media/` | Scripts, styles and images |
| `server/` | Game servers |
| `contracts/` | Soroban contracts (Rust), including `game_bank` and `skill_escrow` |

## How to run

Needs Node.js 20 or newer.

```bash
npm install
npm install @stellar/stellar-sdk@17.4.0 ws
node server/bank-server.js   # game server on :8091
node dev-server.js           # site on http://localhost:3000 (second terminal)
```

Open http://localhost:3000/games/play.html

Environment variables (no secrets are in this repo):

- `JUDGE_SECRET`: judge account secret key. Settlement on the contracts above only works with the project's key, so use the live demo to see settlement.
- `RELAYER_API_KEY`: relayer key for wallet transactions.
- `BANK_ID` (optional): use your own game bank contract.

Accounts, social, news and AI rely on hosted services and may not work fully in a local copy.

## Unfinished

- Testnet only.
- Several standalone game pages run in demo mode; live play goes through the Arena.
- The payment page can fail with a `decimals()` error.

## Proof on testnet

Transaction: https://stellar.expert/explorer/testnet/tx/6e6d2e4a2c2fc3a5869db44e5adf77b3a30b3e96c8bf1f7c8debd6879a95d996

## Demo videos

- [Video 1](https://youtu.be/X_4KqYM4yLQ)
- [Video 2](https://youtu.be/PYTdpxNRWOc)
- [Video 3](https://youtu.be/pBdv0el4tHU)
