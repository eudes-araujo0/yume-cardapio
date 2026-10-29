@echo off
setlocal
cd /d "%~dp0"
echo YUME ESTACAO ONLINE
echo.
set /p YUME_CLOUD_URL=Endereco HTTPS do site Yume (ex.: https://www.yumeculinariaoriental.com.br):
if not defined YUME_CLOUD_URL (
  echo Informe o endereco do site.
  pause
  exit /b 1
)
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0station.ps1"
if errorlevel 1 pause
