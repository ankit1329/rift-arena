param([switch]$Dev)
# Dev helper: restart the game server in the background (Windows).
$p = (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue).OwningProcess
if ($p) { Stop-Process -Id $p -Force; Start-Sleep -Milliseconds 400 }
if ($Dev) { $env:RIFT_DEV = '1' } else { Remove-Item Env:RIFT_DEV -ErrorAction SilentlyContinue }
$root = Split-Path $PSScriptRoot -Parent
Start-Process -FilePath node -ArgumentList 'server/index.js' -WorkingDirectory $root -RedirectStandardOutput "$env:TEMP\rift-server.log" -RedirectStandardError "$env:TEMP\rift-server.err" -WindowStyle Hidden
Start-Sleep -Seconds 3
Get-Content "$env:TEMP\rift-server.log" -Tail 5
Get-Content "$env:TEMP\rift-server.err" -Tail 20
