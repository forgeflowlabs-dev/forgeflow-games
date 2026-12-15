@echo off
cd /d "C:\Users\TestRun\Claude Claw\forgeflow-games"
set PYTHONIOENCODING=utf-8
python pipeline\deploy_game.py --game-dir "C:\Users\TestRun\Claude Claw\forgeflow-games\games\dungeon-forge" --slug dungeon-forge --force --no-portal > "games\dungeon-forge\tools\deploy_df_out.txt" 2>&1
echo EXIT=%ERRORLEVEL% >> "games\dungeon-forge\tools\deploy_df_out.txt"
