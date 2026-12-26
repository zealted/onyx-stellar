'use strict';
/* Server-held paper wallet (REBUILT). Used by game-server.js when WALLET_DB is set.
 * createWallet(path) -> { balance, link, sync, debit, credit, history }
 * Storage: one JSON file (atomic writes). No native modules needed.
 * Env: WALLET_START_MAX (default 1000), WALLET_GAIN_PER_HOUR (default 100). */
const fs = require('fs');
const r2 = x => Math.round(x * 100) / 100;
const START_MAX = +process.env.WALLET_START_MAX || 1000;
const GAIN_PER_HOUR = +process.env.WALLET_GAIN_PER_HOUR || 100;
const HOUR = 3600 * 1000;

function createWallet(file) {
  let db = { users: {} };
  const r7 = x => Math.round(x * 1e7) / 1e7;
  if (fs.existsSync(file)) {
    const buf = fs.readFileSync(file);
    if (buf.slice(0, 15).toString('latin1') === 'SQLite format 3') throw new Error('[wallet] ' + file + ' is a SQLite file from the old wallet. Point WALLET_DB at a new path (e.g. wallet.json) or migrate it first.');
    if (buf.length) db = JSON.parse(buf.toString('utf8'));
  }
  db.x = db.x || { users: {}, tickets: {}, deposits: {} };
  let timer = null;
  function save() {
    if (timer) return;
    timer = setTimeout(() => { timer = null; try { fs.writeFileSync(file + '.tmp', JSON.stringify(db)); fs.renameSync(file + '.tmp', file); } catch (e) { console.error('[wallet] save failed', e.message); } }, 300);
    timer.unref && timer.unref();
  }
  const seen = new Set(); // idempotency for debit/credit with the same reason+ref
  function once(uid, kind, reason, ref) {
    if (ref === undefined || ref === null) return true;
    const k = uid + '|' + kind + '|' + reason + '|' + ref;
    if (seen.has(k)) return false; seen.add(k); if (seen.size > 20000) seen.clear(); return true;
  }
  function log(u, type, amount, ref) { u.h.push({ t: Date.now(), type, amount, balance: u.b, ref: ref || null }); if (u.h.length > 200) u.h.splice(0, u.h.length - 200); }
  const get = uid => db.users[uid] || null;

  return {
    balance(uid) { const u = get(uid); return u ? u.b : null; },
    link(uid, balance) {
      let u = get(uid);
      if (!u) { const n = +balance; u = db.users[uid] = { b: Math.min(START_MAX, isFinite(n) && n >= 0 ? r2(n) : 100), h: [], gains: [] }; log(u, 'link', u.b); save(); }
      return { balance: u.b, linked: true };
    },
    // Browser says its balance is `b`. Losses are accepted at once; gains only up to GAIN_PER_HOUR per rolling hour.
    sync(uid, balance) {
      const u = get(uid); if (!u) return { error: 'link_first' };
      const n = r2(+balance); if (!isFinite(n) || n < 0) return { balance: u.b, surplus: 0 };
      const now = Date.now(); u.gains = (u.gains || []).filter(g => now - g.t < HOUR);
      if (n < u.b) { u.b = n; log(u, 'sync_loss', 0); }
      else if (n > u.b) {
        const used = u.gains.reduce((s, g) => s + g.a, 0), take = Math.max(0, Math.min(n - u.b, GAIN_PER_HOUR - used));
        if (take > 0) { u.b = r2(u.b + take); u.gains.push({ t: now, a: take }); log(u, 'sync_gain', take); }
      }
      save(); return { balance: u.b, surplus: r2(Math.max(0, n - u.b)) };
    },
    debit(uid, amount, reason, ref) {
      const u = get(uid), a = r2(+amount); if (!u) return { ok: false, error: 'no_wallet' };
      if (!isFinite(a) || a <= 0) return { ok: false, error: 'bad_amount', balance: u.b };
      if (!once(uid, 'd', reason, ref)) return { ok: true, balance: u.b, duplicate: true };
      if (u.b < a) { seen.delete(uid + '|d|' + reason + '|' + ref); return { ok: false, error: 'insufficient', balance: u.b }; }
      u.b = r2(u.b - a); log(u, reason || 'debit', -a, ref); save(); return { ok: true, balance: u.b };
    },
    credit(uid, amount, reason, ref) {
      const u = get(uid), a = r2(+amount); if (!u) return { ok: false, error: 'no_wallet', balance: null };
      if (!isFinite(a) || a <= 0) return { ok: false, error: 'bad_amount', balance: u.b };
      if (!once(uid, 'c', reason, ref)) return { ok: true, balance: u.b, duplicate: true };
      u.b = r2(u.b + a); log(u, reason || 'credit', a, ref); save(); return { ok: true, balance: u.b };
    },

    /* ---- Stellar testnet XLM table balance (separate from paper money). 7 decimals. ---- */
    xbalance(uid) { const u = db.x.users[uid]; return u ? u.b : 0; },
    xaddr(uid) { const u = db.x.users[uid]; return u ? u.a || null : null; },
    xsetaddr(uid, a) { const u = db.x.users[uid] = db.x.users[uid] || { b: 0, a: null, h: [] }; if (!u.a) u.a = a; save(); return u.a; },
    xcredit(uid, amount, reason, ref) {
      const a = r7(+amount); if (!isFinite(a) || a <= 0) return { ok: false, error: 'bad_amount' };
      if (!once(uid, 'xc', reason, ref)) return { ok: true, balance: this.xbalance(uid), duplicate: true };
      const u = db.x.users[uid] = db.x.users[uid] || { b: 0, a: null, h: [] };
      u.b = r7(u.b + a); u.h.push({ t: Date.now(), type: reason, amount: a, balance: u.b, ref: ref || null }); if (u.h.length > 200) u.h.shift(); save(); return { ok: true, balance: u.b };
    },
    xdebit(uid, amount, reason, ref) {
      const a = r7(+amount), u = db.x.users[uid]; if (!isFinite(a) || a <= 0) return { ok: false, error: 'bad_amount' };
      if (!u || u.b < a) return { ok: false, error: 'insufficient', balance: u ? u.b : 0 };
      if (!once(uid, 'xd', reason, ref)) return { ok: true, balance: u.b, duplicate: true };
      u.b = r7(u.b - a); u.h.push({ t: Date.now(), type: reason, amount: -a, balance: u.b, ref: ref || null }); if (u.h.length > 200) u.h.shift(); save(); return { ok: true, balance: u.b };
    },
    // Deposit tickets: the exact amount (in stroops, with a unique tail) identifies who is paying.
    xticket(uid, baseXlm, ttlMs) {
      const now = Date.now(), T = db.x.tickets;
      for (const k of Object.keys(T)) if (T[k].exp < now || T[k].done) delete T[k];
      for (const k of Object.keys(T)) if (T[k].uid === uid) delete T[k];   // one open ticket per player
      const base = Math.round(baseXlm * 1e7); let st;
      do { st = base + 100 + Math.floor(Math.random() * 9900); } while (T[st]);
      T[st] = { uid, exp: now + (ttlMs || 30 * 60000), done: false }; save(); return { stroops: st, exp: T[st].exp };
    },
    xclaim(uid, stroops, hash) {   // true once per tx hash, only for the ticket owner
      const t = db.x.tickets[stroops], D = db.x.deposits;
      if (D[hash]) return { ok: false, error: 'already_claimed' };
      if (!t || t.uid !== uid || t.done || t.exp < Date.now()) return { ok: false, error: 'no_matching_ticket' };
      t.done = true; D[hash] = { uid, stroops, t: Date.now() }; save(); return { ok: true };
    },
    history(uid, n) { const u = get(uid); return u ? u.h.slice(-(n || 20)).reverse() : []; },
  };
}
module.exports = { createWallet };
