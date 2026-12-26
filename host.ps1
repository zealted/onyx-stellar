# Run from onyx-final:  .\host.ps1 wss://YOUR-SERVER.onrender.com
param([Parameter(Mandatory)][string]$Server)
robocopy . host-site *.html *.js *.css *.json *.png *.jpg *.jpeg *.webp *.gif *.svg *.ico *.mp3 *.mp4 *.wasm *.woff2 /S /XD node_modules .git .vs bin obj server stellar stellar-src tap-duel-room target contracts tw-src wasm-backup host-site host-server netlify /XF add-*.js patch-*.js upgrade-*.js price-feeder*.js setup-price-feed.js dev-server.js supabase-auth-migration.js package*.json tap-duel-room.html *-live.html | Out-Null
Add-Content host-site\assets\mp-config.js "`nwindow.ONYX_BANK_SERVER = '$Server';"
New-Item -ItemType Directory -Force netlify\functions, host-server | Out-Null
Set-Content netlify\functions\send.js @'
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
'@
Set-Content netlify.toml @'
[build]
  publish = "host-site"
  functions = "netlify/functions"
[[redirects]]
  from = "/api/send"
  to = "/.netlify/functions/send"
  status = 200
'@
Copy-Item server\bank-server.js host-server\
Set-Content host-server\package.json '{"name":"onyx-bank","private":true,"scripts":{"start":"node bank-server.js"},"dependencies":{"@stellar/stellar-sdk":"17.4.0","ws":"^8.18.0"}}'
"Ready: host-site (website) and host-server (game server)"
