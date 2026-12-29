@echo off
rem Brings back the cases of a backup: restore-docker.cmd recoverai-20261229-101500.zip
cd /d "%~dp0docker"
docker info >nul 2>&1 || (echo Please start Docker Desktop first, and wait until it says "Engine running". & pause & exit /b 1)
set ENVFILE=
if exist ..\..\..\.env set ENVFILE=--env-file ..\..\..\.env
if not exist ..\backups mkdir ..\backups
if "%~1"=="" (
  echo Which backup? Start it again with a name from this list, for example: restore-docker.cmd recoverai-20261229-101500.zip
  dir /b /o-n ..\backups\recoverai-*.zip
  pause & exit /b 1
)
docker compose %ENVFILE% --profile tools run --rm --no-deps -T backup check "%~nx1" || (pause & exit /b 1)
echo The cases you see now are replaced by the ones in this backup. They are put aside, not deleted.
set SURE=
set /p SURE=Type yes to go on: 
if /i not "%SURE%"=="yes" (echo Nothing was changed. & exit /b 1)
docker compose %ENVFILE% stop case-api temporal
docker compose %ENVFILE% --profile tools run --rm --no-deps -T backup restore "%~nx1"
set RESULT=%ERRORLEVEL%
docker compose %ENVFILE% up -d --no-build --wait --wait-timeout 300
if "%RESULT%"=="0" (echo Done. Open http://localhost:8080) else (echo The backup was not restored. Your cases are as before.)
pause
exit /b %RESULT%
