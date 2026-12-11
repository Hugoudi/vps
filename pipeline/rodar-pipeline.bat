@echo off
chcp 65001 >nul 2>&1
cd /d "%~dp0\.."
REM Pipeline via painel de controle (console) — escolhe data, limite,
REM tipos, tiers e modo; envio real exige digitar ENVIAR.
npx tsx pipeline/painel.ts
pause
