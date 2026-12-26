# Makes TypeScript bindings for the deployed contracts and puts them in the front-end project.
# Run AFTER deploy.ps1, from the contracts project folder.
# Bindings go into the stellar folder.
$front = ".\stellar"

if (-not (Test-Path ".\onyx-deployed-ids.txt")) { Write-Host "Run deploy.ps1 first." -ForegroundColor Red; exit 1 }
$ids = @{}
Get-Content ".\onyx-deployed-ids.txt" | ForEach-Object {
  if ($_ -match '^(\S+)\s*(\(.*\))?\s*=\s*(\S+)') { $ids[$matches[1]] = $matches[3] }
}

foreach ($name in @("price_guard", "bet_market")) {
  $out = Join-Path $front "packages\$name"
  Write-Host "`n=== bindings: $name ===" -ForegroundColor Cyan
  & stellar contract bindings typescript --network testnet --contract-id $ids[$name] --output-dir $out --overwrite
  if ($LASTEXITCODE -ne 0) { Write-Host "FAILED: $name" -ForegroundColor Red; exit 1 }
  Push-Location $out
  npm install
  npm run build
  Pop-Location
}
Write-Host "`nDONE. Put the IDs from onyx-deployed-ids.txt into the front-end .env" -ForegroundColor Green
