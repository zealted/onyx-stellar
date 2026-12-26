// Feeds REAL BTC prices into your 3 testnet oracles every minute.
// Run from onyx-final:  node price-feeder.js
// Needs: stellar CLI + the "zeal" account (same one deploy.ps1 used).
const { execFile } = require('child_process');

const SOURCE = process.env.STELLAR_SOURCE || 'zeal';
const DECIMALS = Number(process.env.PRICE_DECIMALS || 7);
const EVERY_MS = Number(process.env.FEED_SECONDS || 60) * 1000;
const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT || 20) * 1000;
const MAX_OFF_MEDIAN = 0.03; // ignore a source more than 3% away from the others

const ORACLES = [
  'CAITMZJPSMOWQQMZLU4ZAMCXLGF3CDTH6H7SSKZIG2JVGD6FHTENMSXI',
  'CB652YLYCKIUI5AJ26TIVNHQBQCSXZFCZWJ75FKHO4ZGUIREFS27BR4X',
  'CD72M5GCK72HML6H4XOPG472NUOWKLW5XMJI3NLOTX2AT7RFBIQHWDIL',
];

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

const SOURCES = [
  { name: 'Bitstamp', get: async () => Number((await getJson('https://www.bitstamp.net/api/v2/ticker/btcusd/')).last) },
  { name: 'Coinbase', get: async () => Number((await getJson('https://api.coinbase.com/v2/prices/BTC-USD/spot')).data.amount) },
  { name: 'Kraken',   get: async () => Number(Object.values((await getJson('https://api.kraken.com/0/public/Ticker?pair=XBTUSD')).result)[0].c[0]) },
  { name: 'Binance',  get: async () => Number((await getJson('https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT')).price) },
  { name: 'Bitfinex', get: async () => Number((await getJson('https://api-pub.bitfinex.com/v2/ticker/tBTCUSD'))[6]) },
  { name: 'Gemini',   get: async () => Number((await getJson('https://api.gemini.com/v1/pubticker/btcusd')).last) },
  { name: 'OKX',      get: async () => Number((await getJson('https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT')).data[0].last) },
  { name: 'KuCoin',   get: async () => Number((await getJson('https://api.kucoin.com/api/v1/market/orderbook/level1?symbol=BTC-USDT')).data.price) },
  { name: 'CoinGecko',   get: async () => Number((await getJson('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd')).bitcoin.usd) },
  { name: 'CryptoCompare', get: async () => Number((await getJson('https://min-api.cryptocompare.com/data/price?fsym=BTC&tsyms=USD')).USD) },
  { name: 'Blockchain',  get: async () => Number((await getJson('https://blockchain.info/ticker')).USD.last) },
  { name: 'CoinPaprika', get: async () => Number((await getJson('https://api.coinpaprika.com/v1/tickers/btc-bitcoin')).quotes.USD.price) },
  { name: 'Bybit',       get: async () => Number((await getJson('https://api.bybit.com/v5/market/tickers?category=spot&symbol=BTCUSDT')).result.list[0].lastPrice) },
  { name: 'Bitget',      get: async () => Number((await getJson('https://api.bitget.com/api/v2/spot/market/tickers?symbol=BTCUSDT')).data[0].lastPr) },
  { name: 'MEXC',        get: async () => Number((await getJson('https://api.mexc.com/api/v3/ticker/price?symbol=BTCUSDT')).price) },
  { name: 'Gate',        get: async () => Number((await getJson('https://api.gateio.ws/api/v4/spot/tickers?currency_pair=BTC_USDT'))[0].last) },
  { name: 'CryptoCom',   get: async () => Number((await getJson('https://api.crypto.com/exchange/v1/public/get-tickers?instrument_name=BTC_USDT')).result.data[0].a) },
  { name: 'HTX',         get: async () => Number((await getJson('https://api.huobi.pro/market/detail/merged?symbol=btcusdt')).tick.close) },
];

// Pure function: from fetched results, choose one price per oracle.
function pickPrices(results, count) {
  const ok = results.filter((r) => r.price > 0);
  if (!ok.length) return [];
  const sorted = ok.map((r) => r.price).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const good = ok.filter((r) => Math.abs(r.price - median) / median <= MAX_OFF_MEDIAN);
  const picks = [];
  for (let i = 0; i < count; i++) picks.push(good[i % good.length]); // reuse only if fewer than 3 sources answered
  return picks;
}

function setPrice(oracle, price, ts) {
  return new Promise((resolve, reject) => {
    const args = ['contract', 'invoke', '--id', oracle, '--source', SOURCE, '--network', 'testnet',
      '--', 'set_price', '--price', String(price), '--timestamp', String(ts)];
    execFile('stellar.exe', args, { timeout: 120000 }, (err, _o, errOut) =>
      err ? reject(new Error((errOut || err.message).split('\n').slice(-3).join(' '))) : resolve());
  });
}

async function round() {
  const when = new Date().toLocaleTimeString();
  const results = await Promise.all(SOURCES.map(async (s) => {
    try { return { name: s.name, price: await s.get() }; }
    catch (e) { return { name: s.name, price: 0, error: e.message }; }
  }));
  console.log(`[${when}] answered: ` + results.map((r) => r.price > 0 ? `${r.name} $${r.price}` : `${r.name} (failed)`).join(', '));

  const picks = pickPrices(results, ORACLES.length);
  if (!picks.length) { console.log(`[${when}] no exchange answered. Check your internet. Trying again next round.`); return; }
  const distinct = new Set(picks.map((p) => p.name)).size;
  if (distinct < 2) console.log(`[${when}] WARNING: only ${distinct} exchange answered, so the guard may block bets.`);

  const ts = Math.floor(Date.now() / 1000);
  for (let i = 0; i < ORACLES.length; i++) {   // one at a time: same signing account
    const p = picks[i];
    try {
      await setPrice(ORACLES[i], Math.round(p.price * 10 ** DECIMALS), ts);
      console.log(`[${when}] oracle${i + 1} <- ${p.name}: $${p.price}`);
    } catch (e) {
      console.log(`[${when}] oracle${i + 1} update failed: ${e.message}`);
    }
  }
}

if (require.main === module) {
  console.log(`Price feeder started. Decimals: ${DECIMALS}. Every ${EVERY_MS / 1000}s. Ctrl+C to stop.`);
  (async function loop() { await round(); setTimeout(loop, EVERY_MS); })();
}
module.exports = { pickPrices };
