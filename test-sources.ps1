$urls = [ordered]@{
  "Binance"   = "https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT"
  "CoinGecko" = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd"
  "Coinbase"  = "https://api.coinbase.com/v2/prices/BTC-USD/spot"
  "Kraken"    = "https://api.kraken.com/0/public/Ticker?pair=XBTUSD"
  "Bitstamp"  = "https://www.bitstamp.net/api/v2/ticker/btcusd/"
}
foreach ($k in $urls.Keys) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $out = & curl.exe -s -m 15 $urls[$k] 2>&1
  $ms = $sw.ElapsedMilliseconds
  if ($LASTEXITCODE -eq 0 -and $out) {
    $t = ([string]$out).Trim(); if ($t.Length -gt 70) { $t = $t.Substring(0, 70) }
    Write-Host ("{0,-10} OK    {1,6} ms  {2}" -f $k, $ms, $t) -ForegroundColor Green
  } else {
    Write-Host ("{0,-10} FAIL  {1,6} ms  (curl code {2})" -f $k, $ms, $LASTEXITCODE) -ForegroundColor Red
  }
}
