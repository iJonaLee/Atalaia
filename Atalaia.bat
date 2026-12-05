@echo off
setlocal
cd /d "%~dp0"
if not exist "%~dp0scripts\windows\Atalaia-Interface.ps1" (
  echo Nao encontrei scripts\windows\Atalaia-Interface.ps1.
  pause
  exit /b 1
)
start "" powershell.exe -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0scripts\windows\Atalaia-Interface.ps1"
endlocal
exit /b
