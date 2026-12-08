@echo off
rem Double-click to play Mycelium.
title Mycelium
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Mycelium needs Node.js, a free program that runs it.
  echo  Opening the download page now: install the "LTS" version, then double-click this file again.
  echo.
  start "" "https://nodejs.org/en/download"
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo.
  echo  Installing Mycelium's parts. This takes a minute.
  echo.
  if exist "package-lock.json" (call npm ci --no-audit --no-fund) else (call npm install --no-audit --no-fund)
  if errorlevel 1 (
    echo.
    echo  Something went wrong installing. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

echo.
echo  Starting Mycelium. Your browser will open at http://localhost:5174
echo  Keep this window open while you play. Close it to stop the game.
echo.
call npm run dev -- --port 5174 --strictPort --open
if errorlevel 1 (
  echo.
  echo  Mycelium couldn't start. If it's already running in another window, use that one,
  echo  or close it and double-click this file again.
  pause
)
