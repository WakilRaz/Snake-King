@echo off
title SNAKE KING - Complete Game Test
color 0A

echo ========================================
echo    SNAKE KING - ALL MODES TEST
echo ========================================
echo.

echo [1/7] Checking if server is running...
timeout /t 1 >nul

rem Try to connect to localhost:3000
curl -s http://localhost:3000 >nul 2>&1
if %errorlevel% neq 0 (
    echo [!] Server not running. Starting server...
    start "Snake Server" cmd /c "node server.js"
    echo [*] Waiting for server to start...
    timeout /t 3 >nul
) else (
    echo [✓] Server is already running!
)

echo.
echo [2/7] Opening game in browser...
start http://localhost:3000
timeout /t 2 >nul

echo.
echo ========================================
echo    TEST CHECKLIST
echo ========================================
echo.
echo Please test each mode manually:
echo.
echo [1] SOLO MODE (Open/Closed/Random)
echo     - Click "PLAY SOLO"
echo     - Try all 3 arena types
echo     - Verify game starts
echo     - Test pause with ESC key
echo     - Verify death = game over
echo.
echo [2] 1v1 MODE (Need 2 Players)
echo     - Click "FIND MATCH"
echo     - Select arena type
echo     - Open another browser window for Player 2
echo     - Verify matchmaking works
echo     - Check 3 lives system
echo     - Verify timer counts down
echo.
echo [3] FFA MODE (CRITICAL FIX - Test Respawn!)
echo     - Click "PLAY NOW"
echo     - Select arena type
echo     - Open 1-4 more windows to join
echo     - Die on purpose (hit wall/enemy)
echo     - [IMPORTANT] Verify you RESPAWN immediately
echo     - Check score penalty (-30 points)
echo.
echo [4] 2v2 MODE (Need 4 Players)
echo     - Click "JOIN QUEUE"
echo     - Select arena type
echo     - Open 3 more windows
echo     - Verify team colors (Red vs Blue)
echo     - Check friendly fire is OFF
echo.
echo [5] CUSTOM ROOM
echo     - Click "CREATE"
echo     - Note the 4-letter room code
echo     - Open another window
echo     - Click "Have a Code?" and enter code
echo     - Change settings as host
echo     - Click "START MATCH"
echo.
echo ========================================
echo    CONTROLS
echo ========================================
echo Arrow Keys / WASD - Move snake
echo 1, 2, 3, 4, 5    - Use power-ups
echo ESC              - Pause (Solo mode only)
echo.
echo ========================================
echo.

:menu
echo What would you like to do?
echo.
echo [1] Open another browser window (for multiplayer test)
echo [2] Restart server (if something goes wrong)
echo [3] View server logs
echo [4] Exit
echo.
set /p choice="Enter choice (1-4): "

if "%choice%"=="1" (
    start http://localhost:3000
    echo [✓] New window opened!
    echo.
    goto menu
)

if "%choice%"=="2" (
    echo [*] Stopping server...
    taskkill /FI "WINDOWTITLE eq Snake Server*" /F >nul 2>&1
    timeout /t 2 >nul
    echo [*] Starting fresh server...
    start "Snake Server" cmd /c "node server.js"
    timeout /t 3 >nul
    echo [✓] Server restarted!
    echo.
    goto menu
)

if "%choice%"=="3" (
    echo [*] Opening server window...
    echo     (If minimized, check taskbar for "Snake Server")
    echo.
    goto menu
)

if "%choice%"=="4" (
    echo.
    echo Thank you for testing! 🎮
    echo.
    echo Press any key to exit...
    pause >nul
    exit
)

echo Invalid choice. Try again.
echo.
goto menu
