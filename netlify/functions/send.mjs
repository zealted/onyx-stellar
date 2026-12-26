export default async (req) => {
  const reply = (status, error) => Response.json({ error }, { status });
  if (req.method !== "POST") return reply(405, "POST only");
  if (req.headers.get("origin") !== "https://onyxcapitalog.netlify.app") return reply(403, "origin not allowed");
  const key = process.env.RELAYER_API_KEY;
  if (!key) return reply(503, "relayer not configured");
  const text = await req.text();
  if (text.length > 65536) return reply(413, "body too large");
  let body; try { body = JSON.parse(text); } catch { return reply(400, "bad JSON"); }
  const { func, auth, xdr } = body || {};
  if (!func === !xdr) return reply(400, "send func or xdr");
  const r = await fetch("https://channels.openzeppelin.com/testnet/", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ params: func ? { func, auth } : { xdr } })
  });
  return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json" } });
};
export const config = { path: "/api/send", rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] } };
