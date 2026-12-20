@echo off
setlocal
title Evolution - Local preview
cd /d "%~dp0" || exit /b 1
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js from https://nodejs.org and try again.
  pause
  exit /b 1
)
node play-server.mjs --preview
if errorlevel 1 (
  echo Check whether Evolution is already running on port 18273.
  if not "%EVOLUTION_TEST%"=="1" pause
  exit /b 1
)
