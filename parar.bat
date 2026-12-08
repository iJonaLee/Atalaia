@echo off
setlocal
if /i "%~1"=="/silent" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\parar.ps1" -Silent
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\parar.ps1"
)
exit /b %errorlevel%
