$lines = New-Object System.Collections.Generic.List[string]
function Add($t) { foreach ($l in @($t)) { $lines.Add([string]$l) } }

Add "=== getSafePrice code ==="
Get-ChildItem stellar\src -Recurse -File -Include *.ts,*.tsx | Select-String -Pattern "getSafePrice" -Context 0,16 | Select-Object -First 2 | ForEach-Object {
  Add ($_.Path.Replace((Get-Location).Path + "\", "") + ":" + $_.LineNumber)
  Add $_.Line
  Add $_.Context.PostContext
  Add ""
}

Add "=== New bet label ==="
Get-ChildItem stellar\src -Recurse -File -Include *.tsx | Select-String -Pattern "at or above" | ForEach-Object { Add ($_.Path.Replace((Get-Location).Path + "\", "") + ":" + $_.LineNumber + ": " + $_.Line.Trim()) }

$ids = [ordered]@{
  "oracle1"    = "CAITMZJPSMOWQQMZLU4ZAMCXLGF3CDTH6H7SSKZIG2JVGD6FHTENMSXI"
  "bet_market" = "CCOADUCBBBPVSVW2Q32J3YSC6YVFVX5I6TSDZ5A66FRVJEEE6LYNT2PH"
}
foreach ($k in $ids.Keys) {
  Add ""
  Add ("=== " + $k + " interface ===")
  Add (stellar contract info interface --id $ids[$k] --network testnet 2>&1 | Out-String)
}

Add ""
Add "=== price_guard config (read only) ==="
Add (stellar contract invoke --id CAUGMUI7C4OTWBNSTKY4UEOAYUR4GM2ZUYFH6XKQRNUJRFBH2V4EAI7G --network testnet --source zeal -- config 2>&1 | Out-String)

$path = Join-Path $env:TEMP "onyx-interfaces.txt"
[System.IO.File]::WriteAllText($path, ($lines -join "`r`n"))
Copy-Item $path "$PWD\onyx-interfaces.txt" -Force -ErrorAction SilentlyContinue
Write-Host "Saved:" -ForegroundColor Green
Write-Host $path
Write-Host "$PWD\onyx-interfaces.txt"
