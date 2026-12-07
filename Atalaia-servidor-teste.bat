@echo off
cd /d "%~dp0"
echo Rodando o servidor direto (feche com Ctrl+C)...
echo.
node src\agent.js
echo.
echo Terminou com codigo %errorlevel%
pause
