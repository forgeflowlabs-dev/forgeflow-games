@echo off
cd /d "C:\Users\TestRun\Claude Claw\forgeflow-games\games\dungeon-forge\tools"
python _audit_meshy_cdn.py > audit_out.txt 2>&1
echo EXIT=%ERRORLEVEL% >> audit_out.txt
