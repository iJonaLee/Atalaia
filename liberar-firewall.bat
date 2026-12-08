@echo off
setlocal
if /i "%~1"=="/silent" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\liberar-firewall.ps1" -Silent
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\liberar-firewall.ps1"
)
exit /b %errorlevel%
