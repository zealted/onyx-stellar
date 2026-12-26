'use strict';
/* Stellar relayer proxy. POST /api/send
 * The passkey wallet (browser) sends { func, auth } or { xdr } here. We add the OpenZeppelin
 * Channels API key (server-side only) and forward it. The key never reaches the browser.
 * Env: RELAYER_BASE_URL (https://channels.openzeppelin.com/testnet), RELAYER_API_KEY
 * Before mainnet: bound which transactions you sponsor and watch your relayer credits. */
const MAX_BODY = 64 * 1024;
const WINDOW_MS = 60 * 1000, MAX_PER_WINDOW = +process.env.RELAY_MAX_PER_MIN || 20;
const hits = new Map(); // ip -> [timestamps]

function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > WINDOW_MS) hits.delete(k);
  return arr.length > MAX_PER_WINDOW;
}

function createRelay({ allowed }) {
  return function relayHttp(req, res, cors) {
    const out = (code, obj) => { res.writeHead(code, cors); res.end(JSON.stringify(obj)); };
    if (req.method !== 'POST') return out(405, { error: 'POST only' });

    const base = process.env.RELAYER_BASE_URL, key = process.env.RELAYER_API_KEY;
    if (!base || !key) return out(503, { error: 'relayer not configured' });

    // Cheap first defense only. Origin can be faked by non-browsers, so we also rate limit.
    if (allowed.length && !allowed.includes(req.headers.origin)) return out(403, { error: 'origin not allowed' });
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (limited(ip)) return out(429, { error: 'too many requests' });

    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { out(413, { error: 'body too large' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', async () => {
      if (size > MAX_BODY) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = null; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return out(400, { error: 'body must be a JSON object' });

      const { func, auth, xdr } = body;
      if (func && xdr) return out(400, { error: 'send a function OR a transaction, not both' });
      if (!func && !xdr) return out(400, { error: 'send either a function or a transaction' });
      if ((func && typeof func !== 'string') || (xdr && typeof xdr !== 'string')) return out(400, { error: 'bad field type' });
      if (auth !== undefined && !Array.isArray(auth)) return out(400, { error: 'auth must be an array' });

      const params = func ? { func, auth } : { xdr };
      try {
        const r = await fetch(base.replace(/\/+$/, '') + '/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
          body: JSON.stringify({ params }),
        });
        // Pass the answer through untouched: the kit needs the { success, data } shape as is.
        const text = await r.text();
        res.writeHead(r.ok ? 200 : r.status, cors);
        res.end(text);
      } catch (err) {
        console.error('[stellar-relay]', err && err.message);
        out(502, { error: 'relayer submission failed' });
      }
    });
  };
}

module.exports = { createRelay };
