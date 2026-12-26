// Feeds REAL prices for many coins into your 3 price_feed oracles.
// Run from onyx-final:   node price-feeder-multi.js
// Needs: stellar CLI, the "zeal" account (the oracle admin), and onyx-deployed-ids.txt
// (written by deploy-multi.ps1). Edit the COINS list below to add or remove coins.
const { execFile } = require('child_process');
const fs = require('fs');

const COINS = (process.env.COINS || 'BTC,ETH,XRP,BNB,SOL,DOGE,ADA,TRX,AVAX,LINK')
  .split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
const SOURCE = process.env.STELLAR_SOURCE || 'zeal';
const DECIMALS = Number(process.env.PRICE_DECIMALS || 7);
const EVERY_MS = Number(process.env.FEED_SECONDS || 180) * 1000;
const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT || 15) * 1000;
const MAX_OFF_MEDIAN = 0.03;   // drop a source more than 3% away from the others
const CONCURRENCY = 16;

// Names CoinGecko uses (only needed for coins you add beyond the default ten)
const CG_IDS = { BTC: 'bitcoin', ETH: 'ethereum', XRP: 'ripple', BNB: 'binancecoin', SOL: 'solana',
  DOGE: 'dogecoin', ADA: 'cardano', TRX: 'tron', AVAX: 'avalanche-2', LINK: 'chainlink',
  DOT: 'polkadot', LTC: 'litecoin', XLM: 'stellar', TON: 'the-open-network', SHIB: 'shiba-inu',
  BCH: 'bitcoin-cash', NEAR: 'near', MATIC: 'matic-network', UNI: 'uniswap', ATOM: 'cosmos' };

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const num = (v) => { const n = Number(v); return n > 0 && isFinite(n) ? n : 0; };
// Remember WHY requests fail, so "0 sources" is never a mystery.
function why(e) {
  const c = e && e.cause;
  return String((c && (c.code || c.message)) || (e && e.message) || e).slice(0, 60);
}

// One entry per exchange: how to ask it for COIN priced in USD (or USDT, which is about the same).
const EXCHANGES = [
  { name: 'Binance',  get: async (c) => num((await getJson(`https://api.binance.com/api/v3/ticker/price?symbol=${c}USDT`)).price) },
  { name: 'Bybit',    get: async (c) => num((await getJson(`https://api.bybit.com/v5/market/tickers?category=spot&symbol=${c}USDT`)).result.list[0].lastPrice) },
  { name: 'OKX',      get: async (c) => num((await getJson(`https://www.okx.com/api/v5/market/ticker?instId=${c}-USDT`)).data[0].last) },
  { name: 'Gate',     get: async (c) => num((await getJson(`https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${c}_USDT`))[0].last) },
  { name: 'MEXC',     get: async (c) => num((await getJson(`https://api.mexc.com/api/v3/ticker/price?symbol=${c}USDT`)).price) },
  { name: 'Bitget',   get: async (c) => num((await getJson(`https://api.bitget.com/api/v2/spot/market/tickers?symbol=${c}USDT`)).data[0].lastPr) },
  { name: 'KuCoin',   get: async (c) => num((await getJson(`https://api.kucoin.com/api/v1/market/orderbook/level1?symbol=${c}-USDT`)).data.price) },
  { name: 'CryptoCom',get: async (c) => num((await getJson(`https://api.crypto.com/exchange/v1/public/get-tickers?instrument_name=${c}_USDT`)).result.data[0].a) },
  { name: 'HTX',      get: async (c) => num((await getJson(`https://api.huobi.pro/market/detail/merged?symbol=${c.toLowerCase()}usdt`)).tick.close) },
  { name: 'Coinbase', get: async (c) => num((await getJson(`https://api.coinbase.com/v2/prices/${c}-USD/spot`)).data.amount) },
  { name: 'Kraken',   get: async (c) => { const p = c === 'BTC' ? 'XBT' : c === 'DOGE' ? 'XDG' : c; const j = await getJson(`https://api.kraken.com/0/public/Ticker?pair=${p}USD`); return num(Object.values(j.result)[0].c[0]); } },
  { name: 'Bitstamp', get: async (c) => num((await getJson(`https://www.bitstamp.net/api/v2/ticker/${c.toLowerCase()}usd/`)).last) },
];

// Pure: from a list of {name, price}, keep good ones (near the median), best first.
function cleanSources(list) {
  const ok = list.filter((r) => r.price > 0);
  if (ok.length < 2) return ok;
  const sorted = ok.map((r) => r.price).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return ok.filter((r) => Math.abs(r.price - median) / median <= MAX_OFF_MEDIAN);
}

// Pure: turn per-coin clean sources into one batch per oracle.
// Oracle i gets the i-th source of each coin. A coin with 1 source is skipped.
function buildBatches(perCoin, oracleCount) {
  const batches = Array.from({ length: oracleCount }, () => ({ coins: [], prices: [], names: [] }));
  const skipped = [];
  for (const coin of Object.keys(perCoin)) {
    const good = perCoin[coin];
    if (good.length < 2) { skipped.push(coin); continue; }
    for (let i = 0; i < oracleCount && i < good.length; i++) {
      batches[i].coins.push(coin);
      batches[i].prices.push(BigInt(Math.round(good[i].price * 10 ** DECIMALS)).toString());
      batches[i].names.push(good[i].name);
    }
  }
  return { batches, skipped };
}

async function pool(tasks, limit) {
  const out = new Array(tasks.length);
  let next = 0;
  async function worker() { while (next < tasks.length) { const i = next++; out[i] = await tasks[i](); } }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

async function fetchAll() {
  const errs = {};
  const note = (e) => { const k = why(e); errs[k] = (errs[k] || 0) + 1; };
  const perCoin = {};
  COINS.forEach((c) => (perCoin[c] = []));
  const tasks = [];
  for (const c of COINS) for (const ex of EXCHANGES) {
    tasks.push(async () => { try { const p = await ex.get(c); if (p > 0) perCoin[c].push({ name: ex.name, price: p }); } catch (e) { note(e); } });
  }
  // Two sources that answer for all coins in ONE request each
  const ids = COINS.filter((c) => CG_IDS[c]);
  if (ids.length) {
    tasks.push(async () => { try {
      const j = await getJson(`https://api.coingecko.com/api/v3/simple/price?ids=${ids.map((c) => CG_IDS[c]).join(',')}&vs_currencies=usd`);
      for (const c of ids) { const p = num(j[CG_IDS[c]] && j[CG_IDS[c]].usd); if (p > 0) perCoin[c].push({ name: 'CoinGecko', price: p }); }
    } catch (e) { note(e); } });
  }
  tasks.push(async () => { try {
    const j = await getJson(`https://min-api.cryptocompare.com/data/pricemulti?fsyms=${COINS.join(',')}&tsyms=USD`);
    for (const c of COINS) { const p = num(j[c] && j[c].USD); if (p > 0) perCoin[c].push({ name: 'CryptoCompare', price: p }); }
  } catch (e) { note(e); } });
  await pool(tasks, CONCURRENCY);
  const clean = {};
  for (const c of COINS) clean[c] = cleanSources(perCoin[c]);
  return { clean, raw: perCoin, errs };
}

function readOracleIds() {
  const text = fs.readFileSync('onyx-deployed-ids.txt', 'utf8');
  const ids = {};
  for (const line of text.split(/\r?\n/)) { const m = line.match(/^(\S+)\s*(\(.*\))?\s*=\s*(\S+)/); if (m) ids[m[1]] = m[3]; }
  const list = [ids.oracle_1, ids.oracle_2, ids.oracle_3];
  if (list.some((x) => !x)) throw new Error('oracle_1, oracle_2, oracle_3 not found in onyx-deployed-ids.txt. Run deploy-multi.ps1 first.');
  return list;
}

function setPrices(oracle, coins, prices, ts) {
  return new Promise((resolve, reject) => {
    const assets = JSON.stringify(coins.map((c) => ({ Other: c })));
    const args = ['contract', 'invoke', '--id', oracle, '--source-account', SOURCE, '--network', 'testnet', '--send=yes',
      '--', 'set_prices', '--assets', assets, '--prices', JSON.stringify(prices), '--timestamp', String(ts)];
    execFile('stellar.exe', args, { timeout: 150000 }, (err, _o, errOut) =>
      err ? reject(new Error((errOut || err.message).split('\n').filter(Boolean).slice(-3).join(' '))) : resolve());
  });
}

async function round(oracles) {
  const when = new Date().toLocaleTimeString();
  const { clean, raw, errs } = await fetchAll();
  const line = COINS.map((c) => `${c} ${clean[c].length ? '$' + clean[c][0].price : '-'} (${clean[c].length}/${raw[c].length})`).join(' | ');
  console.log(`[${when}] ${line}`);
  if (COINS.every((c) => raw[c].length === 0)) {
    const top = Object.entries(errs).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} x${n}`).join(' | ');
    console.log(`[${when}] NO EXCHANGE ANSWERED. Most likely your internet or DNS is down. Reasons: ${top || 'none recorded'}`);
    console.log(`[${when}] Test it with: powershell -ExecutionPolicy Bypass -File .\\test-sources.ps1`);
  }
  const { batches, skipped } = buildBatches(clean, oracles.length);
  if (skipped.length) console.log(`[${when}] skipped (fewer than 2 sources): ${skipped.join(', ')}`);
  const ts = Math.floor(Date.now() / 1000);
  for (let i = 0; i < oracles.length; i++) {   // one at a time: same signing account
    const b = batches[i];
    if (!b.coins.length) { console.log(`[${when}] oracle${i + 1}: nothing to send`); continue; }
    try { await setPrices(oracles[i], b.coins, b.prices, ts); console.log(`[${when}] oracle${i + 1} updated: ${b.coins.length} coins`); }
    catch (e) { console.log(`[${when}] oracle${i + 1} FAILED: ${e.message}`); }
  }
}

if (require.main === module) {
  const oracles = readOracleIds();
  console.log(`Multi-coin feeder started. Coins: ${COINS.join(', ')}. Every ${EVERY_MS / 1000}s. Ctrl+C to stop.`);
  (async function loop() { try { await round(oracles); } catch (e) { console.log('Round failed: ' + e.message); } setTimeout(loop, EVERY_MS); })();
}
module.exports = { cleanSources, buildBatches, fetchAll };
