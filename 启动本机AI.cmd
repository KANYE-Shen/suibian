@echo off
setlocal
cd /d "%~dp0"
node server/server.mjs --prompt
if errorlevel 1 pause
