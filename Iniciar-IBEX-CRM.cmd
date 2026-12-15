@echo off
setlocal
set "BACKEND_DIR=%~dp0backend"

if not exist "%BACKEND_DIR%\package.json" (
  echo Backend do IBEX CRM nao encontrado.
  pause
  exit /b 1
)

cd /d "%BACKEND_DIR%"
echo.
echo Iniciando a API local do IBEX CRM. Mantenha esta janela aberta.
echo.
npm.cmd run start:scraper
echo.
echo A API foi encerrada. Veja a mensagem acima.
pause
