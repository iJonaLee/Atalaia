@echo off
setlocal
cd /d "%~dp0"
echo === Diagnostico do Atalaia ===
echo Pasta: %CD%
echo.
if exist "%~dp0.venv\Scripts\python.exe" (
  set "PY=%~dp0.venv\Scripts\python.exe"
) else (
  set "PY=python"
)
echo Python usado: %PY%
"%PY%" --version
echo.
echo --- Testando imports ---
"%PY%" -c "import webview; print('webview OK', webview.__version__ if hasattr(webview,'__version__') else '')"
echo.
echo --- Node ---
if exist "%~dp0runtime\node.exe" ("%~dp0runtime\node.exe" -v) else (node -v)
echo.
echo --- Abrindo a central com erros visiveis ---
"%PY%" "%~dp0desktop\launcher.py"
echo.
echo Codigo de saida: %errorlevel%
if exist "%~dp0data\desktop.log" (
  echo --- data\desktop.log ---
  type "%~dp0data\desktop.log"
)
echo.
pause
