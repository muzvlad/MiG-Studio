@echo off
rem ==============================================================
rem  M&G Studio launcher for Windows.
rem
rem  Builds the studio and starts the production server.
rem  Usage: start.bat [--no-open]
rem
rem  The launcher is intentionally ASCII-only: cmd.exe reads batch
rem  files in the console code page, and UTF-8 text breaks parsing.
rem  All messages and the whole scenario live in scripts/start.mjs.
rem ==============================================================

cd /d "%~dp0"

rem  UTF-8 for the output of child processes: the batch file itself is ASCII,
rem  so switching the code page cannot break the parser.
chcp 65001 >nul 2>&1

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found in PATH.
  echo Install Node.js 24.23.0 ^(LTS^) and run this file again.
  pause
  exit /b 1
)

node scripts\start.mjs %*
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo The studio stopped with exit code %EXIT_CODE%. See the messages above.
  pause
)

exit /b %EXIT_CODE%
