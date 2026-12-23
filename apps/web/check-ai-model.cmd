@echo off
rem Checks the AI model settings in the .env file. Never shows the key.
cd /d "%~dp0"
local-api\.venv\Scripts\python.exe local-api\check_model.py
pause
