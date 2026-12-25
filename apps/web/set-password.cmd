@echo off
rem Gives one person a password for sign-in. The password is never shown.
cd /d "%~dp0"
local-api\.venv\Scripts\python.exe local-api\login.py
pause
