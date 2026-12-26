// Drop-in protection for POST /api/ai/chat (Express). Your backend (onyxlockapi.onrender.com)
// was not part of the upload, so this is NOT applied yet: wire it into that server.
//   npm i express-rate-limit@7 jsonwebtoken
//   app.post('/api/ai/chat', aiChatGuard, yourExistingHandler);
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');

// Identify the caller: verified Supabase JWT -> user id; otherwise fall back to IP.
function callerKey(req) {
  const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
  if (m && process.env.SUPABASE_JWT_SECRET) {
    try { return 'u:' + jwt.verify(m[1], process.env.SUPABASE_JWT_SECRET).sub; } catch (e) { /* fall through */ }
  }
  return 'ip:' + req.ip;               // set app.set('trust proxy', 1) when behind Render's proxy
}
const json429 = (msg) => (req, res) => res.status(429).json({ error: msg });

const perMinute = rateLimit({ windowMs: 60 * 1000, limit: (req) => (callerKey(req).startsWith('u:') ? 10 : 4), keyGenerator: callerKey, standardHeaders: true, legacyHeaders: false, handler: json429('Too many requests. Slow down.') });
const perDay    = rateLimit({ windowMs: 24 * 60 * 60 * 1000, limit: (req) => (callerKey(req).startsWith('u:') ? 150 : 25), keyGenerator: callerKey, standardHeaders: true, legacyHeaders: false, handler: json429('Daily AI limit reached.') });

// The page currently sends its own `system` prompt. Anyone can replay that request with a different
// one and use your key as a free general-purpose model. Ignore it and cap the sizes.
function sanitize(req, res, next) {
  const b = req.body || {};
  const msgs = Array.isArray(b.messages) ? b.messages.slice(-10) : [];
  if (!msgs.length) return res.status(400).json({ error: 'messages required' });
  req.body = {
    messages: msgs.map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content || '').slice(0, 2000) })),
    // use YOUR server-side system prompt; do not forward b.system
    max_tokens: 600,
  };
  next();
}
module.exports = { aiChatGuard: [perMinute, perDay, sanitize] };
