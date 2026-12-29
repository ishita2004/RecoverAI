@echo off
rem Makes a backup of all cases in Docker, while the website keeps running. The file goes to the folder backups.
cd /d "%~dp0docker"
docker info >nul 2>&1 || (echo Please start Docker Desktop first, and wait until it says "Engine running". & pause & exit /b 1)
set ENVFILE=
if exist ..\..\..\.env set ENVFILE=--env-file ..\..\..\.env
if not exist ..\backups mkdir ..\backups
docker compose %ENVFILE% --profile tools run --rm --no-deps -T backup make
set RESULT=%ERRORLEVEL%
echo The backups are in apps\web\backups. They are not encrypted, so do not share them.
if not "%1"=="quiet" pause
exit /b %RESULT%
