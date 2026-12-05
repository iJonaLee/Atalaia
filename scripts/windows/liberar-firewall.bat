@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set "PORTA_CONFIG=%~dp0..\..\data\porta.txt"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$port=3000; if ($env:PORT -match '^\d{1,5}$' -and [int]$env:PORT -gt 0) { $port=[int]$env:PORT } elseif (Test-Path -LiteralPath '%PORTA_CONFIG%') { $value=(Get-Content -LiteralPath '%PORTA_CONFIG%' -Raw).Trim(); if ($value -match '^\d{1,5}$' -and [int]$value -gt 0) { $port=[int]$value } }; if ($port -lt 1 -or $port -gt 65535) { Write-Error 'Porta invalida.'; exit 1 }; netsh advfirewall firewall delete rule name='Atalaia' | Out-Null; netsh advfirewall firewall add rule name='Atalaia' dir=in action=allow protocol=TCP localport=$port profile=any remoteip=localsubnet | Out-Null; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; Write-Host ('Porta ' + $port + ' liberada para o Atalaia. Tente escanear o QR code de novo.')"
if %errorlevel% neq 0 (
  echo Nao foi possivel configurar o firewall.
  pause
  exit /b 1
)
echo.
pause
