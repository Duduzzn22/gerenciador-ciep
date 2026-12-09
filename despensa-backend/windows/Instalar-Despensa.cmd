@echo off
setlocal
echo Despensa Digital - Instalacao assistida
echo A instalacao final sera confirmada no Microsoft Edge.
powershell.exe -NoProfile -File "%~dp0Instalar-Despensa.ps1"
if errorlevel 1 (
  echo Nao foi possivel iniciar o assistente. Consulte LEIA-ME.txt.
  pause
  exit /b 1
)
pause
