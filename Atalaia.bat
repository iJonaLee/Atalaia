@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0Atalaia-Desktop\Atalaia-Desktop.exe" (
  start "" "%~dp0Atalaia-Desktop\Atalaia-Desktop.exe"
  exit /b 0
)
if not exist "%~dp0desktop\launcher.py" (
  echo Nao encontrei a central visual do Atalaia.
  pause
  exit /b 1
)
if exist "%~dp0.venv\Scripts\pythonw.exe" (
  start "" "%~dp0.venv\Scripts\pythonw.exe" "%~dp0desktop\launcher.py"
  exit /b 0
)
where pyw.exe >nul 2>nul
if not errorlevel 1 (
  start "" pyw -3.12 "%~dp0desktop\launcher.py"
  exit /b
)
where pythonw.exe >nul 2>nul
if not errorlevel 1 (
  start "" pythonw.exe "%~dp0desktop\launcher.py"
  exit /b 0
)
if exist "%~dp0.venv\Scripts\python.exe" (
  "%~dp0.venv\Scripts\python.exe" "%~dp0desktop\launcher.py"
  exit /b
)
where py.exe >nul 2>nul
if not errorlevel 1 (
  py -3.12 --version >nul 2>nul
  if not errorlevel 1 (
    py -3.12 "%~dp0desktop\launcher.py"
    exit /b
  )
)
where python.exe >nul 2>nul
if not errorlevel 1 (
  python "%~dp0desktop\launcher.py"
  exit /b
)
echo Python 3.12 nao encontrado. Consulte a secao Desenvolvimento do README.pt-BR.md.
pause
exit /b 1
endlocal
exit /b
