Get-NetTCPConnection -LocalPort 8090 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess }
$env:JUDGE_SECRET = (stellar keys secret judge)
node server\vault-server.js
