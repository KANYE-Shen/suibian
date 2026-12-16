@echo off
setlocal
cd /d "%~dp0"
node server/share.mjs
if errorlevel 1 pause
