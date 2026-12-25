@echo off
rem Puts the saved cases aside, so the next start prepares fresh sample cases. Nothing is deleted.
cd /d "%~dp0"
curl -s -o nul http://localhost:8000/health && (echo RecoverAI is still running. Close its two windows first. & pause & exit /b 1)
if not exist local-api\data (echo There are no saved cases. & pause & exit /b 0)
set name=data-old-%random%%random%
ren local-api\data %name% && echo Done. The old cases are in local-api\%name%. Now double-click start-local.cmd.
pause
