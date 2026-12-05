@echo off
call "%~dp0scripts\windows\liberar-firewall.bat" %*
exit /b %errorlevel%
