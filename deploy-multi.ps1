# ONYXCAPITAL multi-coin upgrade (testnet).
# Deploys: 3 new price oracles (one price per coin), a NEW price guard, a NEW bet market.
# Run from onyx-final (the folder with Cargo.toml):
#   powershell -ExecutionPolicy Bypass -File .\deploy-multi.ps1
# Everything is logged to onyx-deploy-multi-log.txt

if (-not (Test-Path ".\Cargo.toml")) { Write-Host "Run this in onyx-final (where Cargo.toml is)." -ForegroundColor Red; exit 1 }
if (-not (Test-Path ".\contracts\price_feed\src\lib.rs")) { Write-Host "Run first:  node setup-price-feed.js" -ForegroundColor Red; exit 1 }
Start-Transcript -Path ".\onyx-deploy-multi-log.txt" -Force | Out-Null

function Step($t) { Write-Host "`n=== $t ===" -ForegroundColor Cyan }
function Fail($m) { Write-Host "FAILED: $m" -ForegroundColor Red; Stop-Transcript | Out-Null; exit 1 }

# Windows PowerShell 5.1 needs quotes escaped inside JSON args; PowerShell 7.3+ does not.
$needsEscape = $true
if ($null -ne $PSNativeCommandArgumentPassing -and "$PSNativeCommandArgumentPassing" -ne "Legacy") { $needsEscape = $false }
function J([string]$s) { if ($needsEscape) { return $s.Replace('"', '\"') } else { return $s } }

function Deploy([string]$wasm) {
  $out = & stellar contract deploy --wasm $wasm --source-account zeal --network testnet 2>$null
  if ($LASTEXITCODE -ne 0) { Fail "deploy $wasm" }
  return ($out | Select-Object -Last 1).Trim()
}

function Inv([string]$id, [string]$src, [string[]]$a) {
  $o = & stellar contract invoke --id $id --source-account $src --network testnet --send=yes -- @a 2>&1
  $script:lastCode = $LASTEXITCODE
  $o | ForEach-Object { Write-Host $_ }
}

$wasmDir = ".\target\wasm32v1-none\release"
$backup  = ".\wasm-backup"

Step "0. Back up the old contract files (their source code is gone, so keep these safe)"
New-Item -ItemType Directory -Force -Path $backup | Out-Null
foreach ($n in @("bet_market", "price_guard", "mock_oracle")) {
  $src = "$wasmDir\$n.wasm"; $dst = "$backup\$n.wasm"
  if ((Test-Path $src) -and -not (Test-Path $dst)) { Copy-Item $src $dst }
}
foreach ($n in @("bet_market", "price_guard")) {
  if (-not (Test-Path "$backup\$n.wasm")) { Fail "$n.wasm is missing. Do not run cargo clean. Restore it, then run this again." }
}
Write-Host "Backed up in $backup"

Step "1. Build the new price_feed contract"
& stellar contract build
if ($LASTEXITCODE -ne 0) { Fail "build (photo the red lines above)" }
if (-not (Test-Path "$wasmDir\price_feed.wasm")) { Fail "price_feed.wasm was not built" }

Step "2. Wallets"
foreach ($name in @("zeal", "alice", "bob")) {
  $null = & stellar keys address $name 2>$null
  if ($LASTEXITCODE -ne 0) {
    & stellar keys generate $name --network testnet --fund
    if ($LASTEXITCODE -ne 0) { Fail "create wallet $name" }
  }
}
$zeal  = (& stellar keys address zeal).Trim()
$alice = (& stellar keys address alice).Trim()
$bob   = (& stellar keys address bob).Trim()
Write-Host "admin (zeal) = $zeal"

Step "3. Deploy 3 oracles, guard and market"
$o1 = Deploy "$wasmDir\price_feed.wasm"
$o2 = Deploy "$wasmDir\price_feed.wasm"
$o3 = Deploy "$wasmDir\price_feed.wasm"
$guard  = Deploy "$backup\price_guard.wasm"
$market = Deploy "$backup\bet_market.wasm"
$token  = (& stellar contract id asset --asset native --network testnet).Trim()
Write-Host "oracle1=$o1`noracle2=$o2`noracle3=$o3`nguard=$guard`nmarket=$market`ntoken(XLM)=$token"

Step "4. Set the oracle admin (only zeal can write prices)"
foreach ($o in @($o1, $o2, $o3)) {
  Inv $o zeal @("init", "--admin", $zeal)
  if ($script:lastCode -ne 0) { Fail "oracle init $o" }
}

Step "5. Set up guard and market"
$oracles = J "[`"$o1`",`"$o2`",`"$o3`"]"
Inv $guard zeal @("init", "--admin", $zeal, "--oracles", $oracles, "--max_age", "3600", "--max_dev_bps", "500", "--min_sources", "2")
if ($script:lastCode -ne 0) { Fail "guard init" }
Inv $market zeal @("init", "--guard", $guard)
if ($script:lastCode -ne 0) { Fail "market init" }

Step "6. Save contract IDs (old file is kept)"
if (Test-Path ".\onyx-deployed-ids.txt") {
  $stamp = Get-Date -Format "yyyyMMdd-HHmm"
  Copy-Item ".\onyx-deployed-ids.txt" ".\onyx-deployed-ids.old-$stamp.txt" -Force
}
@"
price_guard = $guard
bet_market  = $market
oracle_1    = $o1
oracle_2    = $o2
oracle_3    = $o3
token (XLM) = $token
alice       = $alice
bob         = $bob
"@ | Set-Content -Path ".\onyx-deployed-ids.txt"

Step "7. Point the website at the new guard and market"
$cfg = ".\assets\stellar-config.js"
if (Test-Path $cfg) {
  Copy-Item $cfg "$cfg.bak-multi" -Force
  $t = Get-Content $cfg -Raw
  $t = $t -replace "PRICE_GUARD_ID:\s*'[^']*'", "PRICE_GUARD_ID: '$guard'"
  $t = $t -replace "BET_MARKET_ID:\s*'[^']*'", "BET_MARKET_ID: '$market'"
  Set-Content -Path $cfg -Value $t -Encoding UTF8
  Write-Host "Updated $cfg (backup: stellar-config.js.bak-multi)" -ForegroundColor Green
} else {
  Write-Host "assets\stellar-config.js not found. Put these in it by hand:" -ForegroundColor Yellow
  Write-Host "PRICE_GUARD_ID: '$guard'"
  Write-Host "BET_MARKET_ID: '$market'"
}

Write-Host "`nDONE. Now start the multi-coin feeder:  node price-feeder-multi.js" -ForegroundColor Green
Stop-Transcript | Out-Null
