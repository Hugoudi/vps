@echo off
chcp 65001 >nul 2>&1
setlocal enabledelayedexpansion
cd /d "%~dp0\.."

REM ============================================================
REM  Agenda o pipeline diario no Windows Task Scheduler
REM  Duas tarefas: pipeline (sync+envio) e followups (cadencia)
REM ============================================================

set "PROJECT_DIR=%CD%"
set "LOG_DIR=%PROJECT_DIR%\pipeline\logs"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

where npx >nul 2>&1
if errorlevel 1 (
    echo [ERRO] npx nao encontrado no PATH.
    pause
    exit /b 1
)

echo ============================================================
echo  AGENDAR PIPELINE - LiciteAgora
echo ============================================================
echo.
echo  [1] Diario 09:00 — pipeline completo (sync+valida+envia 100)
echo  [2] Diario 09:00 pipeline + 14:00 follow-ups (recomendado)
echo  [3] Horario customizado
echo  [R] Remover agendamentos
echo  [S] Sair
echo.
set /p OPCAO="  Opcao: "

if /i "%OPCAO%"=="S" exit /b 0

if /i "%OPCAO%"=="R" (
    schtasks /delete /tn "LiciteAgoraPipeline" /f >nul 2>&1
    schtasks /delete /tn "LiciteAgoraFollowup" /f >nul 2>&1
    echo  Agendamentos removidos.
    pause
    exit /b 0
)

set "HORA_PIPE=09:00"
set "COM_FOLLOWUP=0"
if "%OPCAO%"=="2" set "COM_FOLLOWUP=1"
if "%OPCAO%"=="3" (
    set /p HORA_PIPE="  Horario do pipeline (HH:MM): "
    set /p RESP="  Agendar follow-ups tambem? [S/N]: "
    if /i "!RESP!"=="S" set "COM_FOLLOWUP=1"
)

set "CMD_PIPE=cmd /c cd /d \"%PROJECT_DIR%\" && npx tsx pipeline\pipeline-diario.ts >> pipeline\logs\pipeline.log 2>&1"

schtasks /create /tn "LiciteAgoraPipeline" /tr "%CMD_PIPE%" /sc daily /st %HORA_PIPE% /f
if errorlevel 1 (
    echo [ERRO] Falha ao criar tarefa. Rode como Administrador.
    pause
    exit /b 1
)
echo  [OK] LiciteAgoraPipeline — diario %HORA_PIPE%

if "%COM_FOLLOWUP%"=="1" (
    set "CMD_FUP=cmd /c cd /d \"%PROJECT_DIR%\" && npx tsx pipeline\followup.ts >> pipeline\logs\followup.log 2>&1"
    schtasks /create /tn "LiciteAgoraFollowup" /tr "!CMD_FUP!" /sc daily /st 14:00 /f
    echo  [OK] LiciteAgoraFollowup — diario 14:00
)

echo.
echo  Logs em: %LOG_DIR%
pause
