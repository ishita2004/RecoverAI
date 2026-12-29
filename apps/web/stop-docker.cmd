@echo off
rem Stops the containers of RecoverAI. The cases in Docker are kept for the next start.
docker compose -f "%~dp0docker\docker-compose.yml" --profile tools stop
