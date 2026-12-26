# Refreshes the 3 mock oracle prices with the current time (prices go stale after 1 hour).
# Normal:      .\refresh-prices.ps1        -> median 100.5, guard passes
# Bad price:   .\refresh-prices.ps1 -Wild  -> oracle 3 jumps to 200.0, guard must REJECT
# Run from the project folder (needs onyx-deployed-ids.txt from deploy.ps1).
param([switch]$Wild)

if (-not (Test-Path ".\onyx-deployed-ids.txt")) { Write-Host "Run deploy.ps1 first." -ForegroundColor Red; exit 1 }
$ids = @{}
Get-Content ".\onyx-deployed-ids.txt" | ForEach-Object {
  if ($_ -match '^(\S+)\s*(\(.*\))?\s*=\s*(\S+)') { $ids[$matches[1]] = $matches[3] }
}

$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$p3 = "1005000000"
if ($Wild) { $p3 = "2000000000" }
$list = @(
  @{ id = $ids["oracle_1"]; price = "1000000000" },
  @{ id = $ids["oracle_2"]; price = "1010000000" },
  @{ id = $ids["oracle_3"]; price = $p3 }
)
foreach ($o in $list) {
  & stellar contract invoke --id $o.id --source-account zeal --network testnet --send=yes -- set_price --price $o.price --timestamp "$now"
  if ($LASTEXITCODE -ne 0) { Write-Host "FAILED setting price on $($o.id)" -ForegroundColor Red; exit 1 }
}
if ($Wild) { Write-Host "`nOracle 3 is now WILD (200.0). The guard should reject. Run .\refresh-prices.ps1 to restore." -ForegroundColor Yellow }
else { Write-Host "`nPrices refreshed. Median should be 100.5." -ForegroundColor Green }
