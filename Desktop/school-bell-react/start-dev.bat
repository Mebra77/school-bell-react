@echo off
title School Bell — API + Web
cd /d "%~dp0school-bell-react"
if not exist "package.json" (
  echo Run this from Desktop\school-bell-react or use school-bell-react\start-dev.bat inside the repo.
  pause
  exit /b 1
)
call start-dev.bat
