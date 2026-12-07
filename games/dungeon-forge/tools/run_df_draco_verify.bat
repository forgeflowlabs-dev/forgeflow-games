@echo off
cd /d "%~dp0.."
python tools\df_draco_verify.py
if errorlevel 1 exit /b 1
node --check runtime\3d\assets.js
if errorlevel 1 exit /b 1
echo NODE_CHECK_OK
exit /b 0
