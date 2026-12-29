@echo off
rem Opens a page in the browser with the tables of PostgreSQL. You can only look. Start RecoverAI first with start-docker.cmd.
cd /d "%~dp0docker"
docker info >nul 2>&1 || (echo Please start Docker Desktop first, and wait until it says "Engine running". & pause & exit /b 1)
set ENVFILE=
if exist ..\..\..\.env set ENVFILE=--env-file ..\..\..\.env
docker compose %ENVFILE% exec -T postgres psql -q -v ON_ERROR_STOP=1 -U recoverai < view-only.sql || (echo The database is not running. Double-click start-docker.cmd first. & pause & exit /b 1)
docker compose %ENVFILE% --profile tools up -d --no-deps --force-recreate database-page || (pause & exit /b 1)
timeout /t 2 /nobreak >nul 2>&1
echo.
echo Your database: http://localhost:8081
if not "%1"=="quiet" start http://localhost:8081
