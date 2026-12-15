@echo off
cd /d "C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth"
node _harness/probe_sim.ts --det 2 --meta fresh > _harness\scratch\tp\T0\base_fresh.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\base_fresh.log
node _harness/probe_sim.ts --det 2 --meta full > _harness\scratch\tp\T0\base_full.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\base_full.log
