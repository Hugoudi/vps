@echo off
rem Autostart LiciteAgora — roda no logon do Windows.
rem Sobe: Docker -> Evolution (auto-start dos containers) -> Gabriel -> pipeline.
cd /d C:\Users\User\liciteagora

rem 1. Docker Desktop
start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"

rem 2. Espera o daemon responder (ate ~3 min)
set tries=0
:waitdocker
docker ps >nul 2>&1 && goto dockerok
set /a tries+=1
if %tries% GEQ 18 goto falha
timeout /t 10 /nobreak >nul
goto waitdocker
:dockerok

rem 3. Espera a Evolution responder (containers tem restart: unless-stopped)
set tries=0
:waitEvo
curl -s -m 5 -o nul -w "%%{http_code}" http://localhost:8080 2>nul | findstr /r "^[0-9]" >nul && goto evook
set /a tries+=1
if %tries% GEQ 18 goto falha
timeout /t 10 /nobreak >nul
goto waitEvo
:evook

rem 4. Gabriel (via launcher com workaround de DNS/IPv4 do Neon)
start "gabriel" /min cmd /c "node _subir-gabriel.cjs >> _gabriel-svc.log 2>&1"

rem 5. Pipeline continuo (enriquecimento + validacao zero-bounce)
start "pipeline" /min cmd /c "node _pipeline-continuo.cjs >> _pipeline-continuo.log 2>&1"

echo %date% %time% autostart OK >> _autostart.log
exit /b 0

:falha
echo %date% %time% autostart FALHOU (tries=%tries%) >> _autostart.log
exit /b 1
