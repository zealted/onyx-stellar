// Minimal local server for testing the Stellar passkey wallet.
// Serves the site on http://localhost:3000 and forwards /api/send to the relayer.
// Does NOT include duels, wallet DB or AI chat. Those files are missing.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const RELAYER_BASE_URL = (process.env.RELAYER_BASE_URL || 'https://channels.openzeppelin.com/testnet').replace(/\/+$/, '');
const RELAYER_API_KEY = process.env.RELAYER_API_KEY || '';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
};

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 200000) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > limit) { req.destroy(); resolve(null); } });
    req.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve(null); } });
  });
}

async function handleSend(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'post_only' });
  if (!RELAYER_API_KEY) return send(res, 500, { error: 'RELAYER_API_KEY is not set' });

  const origin = req.headers.origin;
  if (origin && origin !== `http://${req.headers.host}`) return send(res, 403, { error: 'origin mismatch' });

  const body = await readBody(req);
  if (!body || typeof body !== 'object') return send(res, 400, { error: 'request body must be a JSON object' });
  const { func, auth, xdr } = body;
  if (func && xdr) return send(res, 400, { error: 'send a function OR a transaction, not both' });
  if (!func && !xdr) return send(res, 400, { error: 'send either a function or a transaction' });

  const params = func ? { func, auth } : { xdr };
  try {
    const r = await fetch(`${RELAYER_BASE_URL}/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RELAYER_API_KEY}` },
      body: JSON.stringify({ params }),
    });
    const text = await r.text();
    res.writeHead(r.ok ? 200 : r.status, { 'Content-Type': 'application/json' });
    res.end(text);
  } catch (e) {
    console.error('[send]', e);
    send(res, 502, { error: e.message || 'relayer submission failed' });
  }
}

function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'not_found' });
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
}

http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);

  if (url === '/health') return send(res, 200, { ok: true, relayerKey: !!RELAYER_API_KEY });
  if (url === '/api/send') return handleSend(req, res);

  if (url.endsWith('.html')) {            // /stellar-bets.html -> /stellar-bets
    res.writeHead(301, { Location: (url.slice(0, -5) || '/') + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '') });
    return res.end();
  }

  let rel = url === '/' ? 'index.html' : url.replace(/^\/+/, '');
  let file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) return send(res, 403, { error: 'forbidden' });
  if (rel.includes('node_modules') || rel.startsWith('server') || rel.startsWith('.')) return send(res, 404, { error: 'not_found' });

  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) return serveFile(res, file);
    if (!path.extname(file) && fs.existsSync(file + '.html')) return serveFile(res, file + '.html');
    send(res, 404, { error: 'not_found' });
  });
}).listen(PORT, () => {
  console.log(`Dev server running: http://localhost:${PORT}/stellar-bets`);
  console.log(RELAYER_API_KEY ? 'Relayer key: set' : 'WARNING: RELAYER_API_KEY is not set, wallet signup will fail');
});
