# ONYXCAPITAL price guard + bet market: testnet deploy and demo.
# Run from the project folder (the one with Cargo.toml):
#   Set-ExecutionPolicy -Scope Process Bypass
#   .\deploy.ps1
# Everything is logged to onyx-deploy-log.txt (contains your tx hashes).

if (-not (Test-Path ".\Cargo.toml")) { Write-Host "Run this in the project folder (where Cargo.toml is)." -ForegroundColor Red; exit 1 }
Start-Transcript -Path ".\onyx-deploy-log.txt" -Force | Out-Null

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

Step "1. Build contracts"
& stellar contract build
if ($LASTEXITCODE -ne 0) { Fail "build" }

Step "2. Wallets (testnet, free coins)"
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
Write-Host "zeal=$zeal`nalice=$alice`nbob=$bob"

Step "3. Deploy contracts"
$wasmDir = ".\target\wasm32v1-none\release"
$o1 = Deploy "$wasmDir\mock_oracle.wasm"
$o2 = Deploy "$wasmDir\mock_oracle.wasm"
$o3 = Deploy "$wasmDir\mock_oracle.wasm"
$guard  = Deploy "$wasmDir\price_guard.wasm"
$market = Deploy "$wasmDir\bet_market.wasm"
$token  = (& stellar contract id asset --asset native --network testnet).Trim()
Write-Host "oracle1=$o1`noracle2=$o2`noracle3=$o3`nguard=$guard`nmarket=$market`ntoken(XLM)=$token"

Step "4. Set oracle prices (7 decimals: 100.0 = 1000000000)"
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
Inv $o1 zeal @("set_price", "--price", "1000000000", "--timestamp", "$now")
Inv $o2 zeal @("set_price", "--price", "1010000000", "--timestamp", "$now")
Inv $o3 zeal @("set_price", "--price", "1005000000", "--timestamp", "$now")

Step "5. Set up guard and market"
$oracles = J "[`"$o1`",`"$o2`",`"$o3`"]"
Inv $guard zeal @("init", "--admin", $zeal, "--oracles", $oracles, "--max_age", "3600", "--max_dev_bps", "500", "--min_sources", "2")
if ($script:lastCode -ne 0) { Write-Host "If an argument name was rejected, run: stellar contract invoke --id $guard --network testnet -- init --help" -ForegroundColor Yellow; Fail "guard init" }
Inv $market zeal @("init", "--guard", $guard)
if ($script:lastCode -ne 0) { Fail "market init" }

$asset = J '{"Other":"BTC"}'

Step "6. PASS demo: guard returns the median (expect 1005000000)"
Inv $guard zeal @("get_price", "--asset", $asset)

Step "7. FAIL demo: oracle3 goes wild (200.0), guard must reject"
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
Inv $o3 zeal @("set_price", "--price", "2000000000", "--timestamp", "$now")
Inv $guard zeal @("get_price", "--asset", $asset)
if ($script:lastCode -ne 0) { Write-Host "REJECTED as expected. The guard blocked the bad price." -ForegroundColor Green }
else { Write-Host "WARNING: guard did not reject. Check the contract." -ForegroundColor Yellow }

Step "8. Fix oracle3 and refresh times"
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
Inv $o1 zeal @("set_price", "--price", "1000000000", "--timestamp", "$now")
Inv $o2 zeal @("set_price", "--price", "1010000000", "--timestamp", "$now")
Inv $o3 zeal @("set_price", "--price", "1005000000", "--timestamp", "$now")

Step "9. Bet: alice bets BTC >= 100.0 with 10 XLM, bob bets below"
$deadline = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 120
Inv $market alice @("create_bet", "--creator", $alice, "--token", $token, "--asset", $asset, "--target", "1000000000", "--stake", "100000000", "--deadline", "$deadline")
if ($script:lastCode -ne 0) { Fail "create_bet" }
Inv $market bob @("join", "--id", "0", "--opponent", $bob)
if ($script:lastCode -ne 0) { Fail "join" }

Step "10. Waiting 130 seconds for the deadline"
Start-Sleep -Seconds 130
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
Inv $o1 zeal @("set_price", "--price", "1000000000", "--timestamp", "$now")
Inv $o2 zeal @("set_price", "--price", "1010000000", "--timestamp", "$now")
Inv $o3 zeal @("set_price", "--price", "1005000000", "--timestamp", "$now")

Step "11. Settle (price 100.5 >= 100.0, so alice should win)"
Inv $market bob @("settle", "--id", "0")
if ($script:lastCode -ne 0) { Fail "settle" }

Step "12. Save contract IDs"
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
Write-Host "`nDONE. IDs saved in onyx-deployed-ids.txt. Tx hashes are in onyx-deploy-log.txt" -ForegroundColor Green
Stop-Transcript | Out-Null
