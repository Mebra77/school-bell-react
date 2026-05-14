@echo off
title School Bell — API + Web
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is not in PATH. Install LTS from https://nodejs.org then try again.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [1/3] npm install ^(root^)...
  call npm install
)
if not exist "backend\node_modules\" (
  echo [2/3] npm install ^(backend^)...
  call npm install --prefix backend
)
if not exist "frontend\node_modules\" (
  echo [3/3] npm install ^(frontend^)...
  call npm install --prefix frontend
)

echo.
echo Starting API on port 4000 and site on port 5173...
echo Open: http://localhost:5173   Login: admin / admin123
echo Close this window to stop both.
echo.
call npm run dev
pause
