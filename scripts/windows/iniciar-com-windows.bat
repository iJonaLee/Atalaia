@echo off
powershell -NoProfile -Command "$s=(New-Object -COM WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\Atalaia.lnk');$s.TargetPath='%~dp0iniciar.vbs';$s.Arguments='silencioso';$s.WorkingDirectory='%~dp0';$s.Save()"
echo Pronto. O Atalaia vai iniciar sozinho quando o Windows ligar.
timeout /t 3 >nul
