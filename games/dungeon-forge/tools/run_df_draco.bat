@echo off
cd /d "%~dp0.."
python tools\df_draco_pack.py
echo EXIT %ERRORLEVEL%
