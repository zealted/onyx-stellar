'use strict';
/* Stellar testnet XLM table balance (NEW). Routes: GET /xlm/info, POST /xlm/ticket, /xlm/deposit, /xlm/withdraw
 * Players deposit test XLM to the pot with their passkey wallet; the server credits an XLM table balance that the
 * server-judged games (duels, tables) move. Withdraw pays back to the address that deposited.
 * Env: XLM_POT_SECRET (funded testnet key, S...), STELLAR_RPC_URL, STELLAR_PASSPHRASE, NATIVE_TOKEN_CONTRACT,
 *      XLM_MIN_DEPOSIT (1), XLM_MAX_DEPOSIT (1000), XLM_MAX_WITHDRAW (1000). Needs: npm i @stellar/stellar-sdk */
const STROOP = 1e7;
const num = (v, d) => (isFinite(+v) && +v > 0 ? +v : d);

function realChain() {
  const sdk = require('@stellar/stellar-sdk'), rpcmod = sdk.rpc || require('@stellar/stellar-sdk/rpc');
  const RPC = process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
  const PASS = process.env.STELLAR_PASSPHRASE || 'Test SDF Network ; September 2015';
  const NATIVE = process.env.NATIVE_TOKEN_CONTRACT || 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
  const kp = sdk.Keypair.fromSecret(process.env.XLM_POT_SECRET), server = new rpcmod.Server(RPC);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  return {
    pot: kp.publicKey(),
    // Read a finished transaction and return the native-token transfer it made: { from, to, stroops }
    async readTransfer(hash) {
      let t; for (let i = 0; i < 8; i++) { t = await server.getTransaction(hash); if (t.status !== 'NOT_FOUND') break; await sleep(1500); }
      if (!t || t.status !== 'SUCCESS') throw new Error('transaction not successful (' + (t && t.status) + ')');
      let tx = sdk.TransactionBuilder.fromXDR(t.envelopeXdr, PASS); if (tx.innerTransaction) tx = tx.innerTransaction;
      for (const op of tx.operations) {
        if (op.type !== 'invokeHostFunction') continue;
        if (op.func.switch().name !== 'hostFunctionTypeInvokeContract') continue; const f = op.func.invokeContract();
        if (sdk.Address.fromScAddress(f.contractAddress()).toString() !== NATIVE || f.functionName().toString() !== 'transfer') continue;
        const a = f.args(); return { from: sdk.scValToNative(a[0]), to: sdk.scValToNative(a[1]), stroops: String(sdk.scValToNative(a[2])) };
      }
      throw new Error('no XLM transfer found in that transaction');
    },
    async send(to, stroops) {
      const acct = await server.getAccount(kp.publicKey());
      let tx = new sdk.TransactionBuilder(acct, { fee: sdk.BASE_FEE, networkPassphrase: PASS })
        .addOperation(new sdk.Contract(NATIVE).call('transfer', new sdk.Address(kp.publicKey()).toScVal(), new sdk.Address(to).toScVal(), sdk.nativeToScVal(BigInt(stroops), { type: 'i128' })))
        .setTimeout(60).build();
      tx = await server.prepareTransaction(tx); tx.sign(kp);
      const r = await server.sendTransaction(tx); if (r.status === 'ERROR') throw new Error('send failed');
      for (let i = 0; i < 20; i++) { const g = await server.getTransaction(r.hash); if (g.status === 'SUCCESS') return r.hash; if (g.status === 'FAILED') throw new Error('transfer failed'); await sleep(1500); }
      throw new Error('transfer timed out');
    },
  };
}

function createXlm({ wallet, userOfToken, readJson, chain }) {
  if (!wallet) return null;
  if (!chain) { if (!process.env.XLM_POT_SECRET) return null; chain = realChain(); }
  const MIN = num(process.env.XLM_MIN_DEPOSIT, 1), MAX = num(process.env.XLM_MAX_DEPOSIT, 1000), WMAX = num(process.env.XLM_MAX_WITHDRAW, 1000);
  const locks = new Set(), fmt = st => (Number(st) / STROOP).toFixed(7);
  return async function xlmHttp(req, res, cors) {
    const out = (c, o) => { res.writeHead(c, cors); res.end(JSON.stringify(o)); };
    const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const u = await userOfToken(tok); if (!u) return out(401, { error: 'sign_in_required' });
    const path = req.url.split('?')[0];
    if (locks.has(u.uid)) return out(429, { error: 'busy' });
    locks.add(u.uid);
    try {
      if (req.method === 'GET' && path === '/xlm/info') return out(200, { enabled: true, pot: chain.pot, balance: wallet.xbalance(u.uid), address: wallet.xaddr(u.uid), min: MIN, max: MAX });
      const body = await readJson(req); if (!body) return out(400, { error: 'bad_json' });
      if (path === '/xlm/ticket') {
        const a = +body.amount; if (!isFinite(a) || a < MIN || a > MAX) return out(400, { error: 'amount_range', min: MIN, max: MAX });
        const t = wallet.xticket(u.uid, Math.floor(a)); return out(200, { pot: chain.pot, amount: fmt(t.stroops), expires: t.exp });
      }
      if (path === '/xlm/deposit') {
        const hash = String(body.hash || ''); if (!/^[0-9a-f]{64}$/i.test(hash)) return out(400, { error: 'bad_hash' });
        let tr; try { tr = await chain.readTransfer(hash); } catch (e) { return out(422, { error: 'unreadable', message: e.message }); }
        if (tr.to !== chain.pot) return out(422, { error: 'not_to_pot' });
        const c = wallet.xclaim(u.uid, Number(tr.stroops), hash); if (!c.ok) return out(409, { error: c.error });
        wallet.xsetaddr(u.uid, tr.from);
        const r = wallet.xcredit(u.uid, Number(tr.stroops) / STROOP, 'deposit', hash); return out(200, { balance: r.balance, credited: fmt(tr.stroops) });
      }
      if (path === '/xlm/withdraw') {
        const a = +body.amount, to = wallet.xaddr(u.uid); if (!to) return out(400, { error: 'no_deposit_address' });
        if (!isFinite(a) || a <= 0 || a > WMAX) return out(400, { error: 'amount_range', max: WMAX });
        const stroops = Math.round(a * STROOP), id = 'w' + Date.now(), d = wallet.xdebit(u.uid, stroops / STROOP, 'withdraw', id);
        if (!d.ok) return out(400, { error: d.error, balance: d.balance });
        try { const hash = await chain.send(to, stroops); return out(200, { hash, balance: d.balance }); }
        catch (e) { const r = wallet.xcredit(u.uid, stroops / STROOP, 'withdraw_refund', id); return out(502, { error: 'send_failed', balance: r.balance }); }
      }
      out(404, { error: 'not_found' });
    } catch (e) { out(500, { error: 'xlm_error' }); } finally { locks.delete(u.uid); }
  };
}
module.exports = { createXlm };
