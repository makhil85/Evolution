@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required to share Evolution on local Wi-Fi.
  pause
  exit /b 1
)
node "scripts\wifi\server.cjs"
pause
