// Keeps the relayer key on Netlify, never in the website
exports.handler = async (e) => {
  const origin = e.headers.origin;
  if (e.httpMethod !== 'POST' || (origin && new URL(origin).host !== e.headers.host)) return { statusCode: 403, body: '{}' };
  const { func, auth, xdr } = JSON.parse(e.body || '{}');
  const r = await fetch('https://channels.openzeppelin.com/testnet/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.RELAYER_API_KEY },
    body: JSON.stringify({ params: func ? { func, auth } : { xdr } })
  });
  return { statusCode: r.status, headers: { 'Content-Type': 'application/json' }, body: await r.text() };
};
