@echo off
rem Starts RecoverAI in Docker: 15 containers. Your cases of start-local.cmd are not touched.
cd /d "%~dp0docker"
docker info >nul 2>&1 || (echo Please start Docker Desktop first, and wait until it says "Engine running". & pause & exit /b 1)
set ENVFILE=
if exist ..\..\..\.env set ENVFILE=--env-file ..\..\..\.env
echo Building. The first time takes a few minutes.
docker compose %ENVFILE% build case-api web || (pause & exit /b 1)
docker volume inspect recoverai-demo_cases >nul 2>&1 && (
  echo Making a backup of your cases first.
  if not exist ..\backups mkdir ..\backups
  docker compose %ENVFILE% --profile tools run --rm --no-deps -T backup make || echo There is no new backup. Your cases are not changed.
)
echo Starting the containers.
docker compose %ENVFILE% up -d --no-build --wait --wait-timeout 300 || (echo Something did not start. Look in Docker Desktop, in the group recoverai-demo. & pause & exit /b 1)
docker compose %ENVFILE% ps --format "table {{.Service}}\t{{.Status}}"
echo.
echo RecoverAI:      http://localhost:8080
echo Temporal page:  http://localhost:8233
echo API (Swagger):  http://localhost:8080/api/docs
echo Grafana:        http://localhost:3002
if not "%1"=="quiet" start http://localhost:8080
