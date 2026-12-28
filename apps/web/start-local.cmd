@echo off
rem Starts the temporary local API and the web app. Close the two windows to stop them.
cd /d "%~dp0"
curl -s -o nul http://localhost:8000/health && (echo RecoverAI is already running. & start http://localhost:5173 & exit /b 0)
if not exist local-api\.venv\Scripts\python.exe (
  echo Setting up Python for the first time. This takes a minute or two.
  python -m venv local-api\.venv || exit /b 1
  local-api\.venv\Scripts\python.exe -m pip install -q -r local-api\requirements.txt || exit /b 1
)
rem An older setup may miss a package that was added later.
local-api\.venv\Scripts\python.exe -c "import fpdf" 2>nul || local-api\.venv\Scripts\python.exe -m pip install -q -r local-api\requirements.txt || exit /b 1
if not exist node_modules\@lucasmarkes\hairline call npm install
start "RecoverAI local API" cmd /k local-api\.venv\Scripts\python.exe local-api\server.py
set VITE_API_URL=http://localhost:8000
start "RecoverAI web" cmd /k npm run dev
timeout /t 6 /nobreak >nul
start http://localhost:5173
