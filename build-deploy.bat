@echo off
cd /d "%~dp0"

echo === BUILD ===
npx next build 2>&1 | findstr /i "error TS"
if %errorlevel% equ 0 (
  echo BUILD_OK
) else (
  echo BUILD_FAILED
  exit /b 1
)

echo === DEPLOY ===
npx vercel --yes --prod 2>&1 | findstr /i "Production"
