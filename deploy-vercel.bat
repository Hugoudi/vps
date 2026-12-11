@echo off
echo =========================================
echo Deploy para Vercel
echo =========================================
echo.
cd /d "%~dp0"
echo Diretorio: %CD%
echo.
echo Instalando dependencias...
call npm install
echo.
echo Fazendo deploy...
call npx vercel --yes --prod
echo.
echo Deploy concluido!
echo =========================================
pause
