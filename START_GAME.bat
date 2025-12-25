@echo off
title Snake King IO Server
color 0a
cls
echo ===============================================
echo       SNAKE KING IO - GAME SERVER LAUNCHER
echo ===============================================
echo.
echo [1] Checking Dependencies...
call npm install
echo.
echo [2] Starting Server...
echo.
echo Server running at http://localhost:3000
echo minimize this window, do not close it!
echo.
start http://localhost:3000
node server.js
pause
