@echo off
rem Puts the saved cases aside, so the next start has no cases at all. Nothing is deleted.
rem To get the sample cases again, use fresh-start.cmd.
cd /d "%~dp0"
curl -s -o nul http://localhost:8000/health && (echo RecoverAI is still running. Close its two windows first. & pause & exit /b 1)
if not exist local-api\data goto empty
set name=data-old-%random%%random%
ren local-api\data %name% || (pause & exit /b 1)
echo The old cases are in local-api\%name%.
:empty
mkdir local-api\data
type nul > local-api\data\no-samples
echo Done. Now double-click start-local.cmd. The website starts without cases.
pause
