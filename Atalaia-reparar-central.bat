@echo off
setlocal
cd /d "%~dp0"

echo ========================================
echo   Atalaia - Reparar Central Desktop
echo ========================================
echo.

if not exist ".venv\Scripts\python.exe" (
  echo [1/4] Ambiente .venv nao encontrado. Criando com Python 3.12...
  py -3.12 -m venv .venv
  if errorlevel 1 (
    echo ERRO: Python 3.12 nao encontrado. Instale o Python 3.12 64-bit e tente novamente.
    pause
    exit /b 1
  )
  ".venv\Scripts\python.exe" -m pip install --upgrade pip
  ".venv\Scripts\python.exe" -m pip install -r desktop\requirements.txt
)

echo [1/4] Versao do Python na .venv:
".venv\Scripts\python.exe" --version
echo.

echo [2/4] Desbloqueando arquivos da .venv...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -Path '.\.venv' -Recurse -ErrorAction SilentlyContinue | Unblock-File"
echo.

echo [3/4] Testando pythonnet (clr)...
".venv\Scripts\python.exe" -c "import clr; print('clr OK')"
if not errorlevel 1 goto :sucesso

echo.
echo [4/4] Reinstalando pythonnet 3.2.1 e clr_loader 0.3.1...
".venv\Scripts\python.exe" -m pip install --force-reinstall --no-cache-dir pythonnet==3.2.1 clr_loader==0.3.1
".venv\Scripts\python.exe" -c "import clr; print('clr OK')"
if not errorlevel 1 goto :sucesso

echo.
echo Ainda falhou. Testando versao estavel pythonnet 3.0.5 e clr_loader 0.2.7.post0...
".venv\Scripts\python.exe" -m pip install --force-reinstall --no-cache-dir pythonnet==3.0.5 clr_loader==0.2.7.post0
".venv\Scripts\python.exe" -c "import clr; print('clr OK')"
if not errorlevel 1 goto :sucesso

echo.
echo ========================================
echo   Nao foi possivel corrigir automaticamente.
echo   Copie ou tire print do erro acima.
echo ========================================
pause
exit /b 1

:sucesso
echo.
echo ========================================
echo   Tudo certo! Central pronta para abrir.
echo ========================================
echo Iniciando Atalaia...
start "" "%~dp0Atalaia.bat"
pause
exit /b 0
