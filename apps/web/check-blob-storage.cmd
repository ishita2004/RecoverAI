@echo off
rem Checks the Azure Blob Storage settings in the .env file with a small test file. Never shows the key.
cd /d "%~dp0docker"
docker info >nul 2>&1 || (echo Please start Docker Desktop first, and wait until it says "Engine running". & pause & exit /b 1)
set ENVFILE=
if exist ..\..\..\.env set ENVFILE=--env-file ..\..\..\.env
docker compose %ENVFILE% run --rm --no-deps -T case-api python blobs.py check
set RESULT=%ERRORLEVEL%
if not "%1"=="quiet" pause
exit /b %RESULT%
