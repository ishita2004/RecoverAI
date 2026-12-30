@echo off
rem Adds the invented sample cases to RecoverAI in Docker. Your own cases stay as they are. A second time adds nothing twice.
cd /d "%~dp0docker"
docker info >nul 2>&1 || (echo Please start Docker Desktop first, and wait until it says "Engine running". & pause & exit /b 1)
set ENVFILE=
if exist ..\..\..\.env set ENVFILE=--env-file ..\..\..\.env
echo Making a backup of your cases first.
if not exist ..\backups mkdir ..\backups
docker compose %ENVFILE% --profile tools run --rm --no-deps -T backup make || (echo There is no backup, so nothing was changed. Run start-docker.cmd first. & pause & exit /b 1)
docker compose %ENVFILE% exec -T case-api touch /data/cases/add-samples || (echo The website is not running. Run start-docker.cmd first. & pause & exit /b 1)
echo Adding the sample cases. This takes about a minute. Everybody has to sign in again.
docker compose %ENVFILE% restart case-api
docker compose %ENVFILE% up -d --no-build --wait --wait-timeout 300 || (echo Something did not start. Look in Docker Desktop, in the group recoverai-demo. & pause & exit /b 1)
echo Done. Open http://localhost:8080
if not "%1"=="quiet" pause
