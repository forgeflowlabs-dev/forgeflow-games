@echo off
cd /d "C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth"
node _harness/probe_sim.ts --det 2 --meta fresh > _harness\scratch\tp\T0\after_fresh.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\after_fresh.log
node _harness/probe_sim.ts --det 2 --meta full > _harness\scratch\tp\T0\after_full.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\after_full.log
node _harness/probe_ai.ts > _harness\scratch\tp\T0\probe_ai.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_ai.log
node _harness/probe_city.ts > _harness\scratch\tp\T0\probe_city.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_city.log
node _harness/probe_combat.ts > _harness\scratch\tp\T0\probe_combat.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_combat.log
node _harness/probe_econ.ts > _harness\scratch\tp\T0\probe_econ.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_econ.log
node _harness/probe_titan.ts > _harness\scratch\tp\T0\probe_titan.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_titan.log
node _harness/probe_upgrades.ts > _harness\scratch\tp\T0\probe_upgrades.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_upgrades.log
node _harness/probe_ult.ts > _harness\scratch\tp\T0\probe_ult.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_ult.log
node _harness/probe_evolutions.ts > _harness\scratch\tp\T0\probe_evolutions.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_evolutions.log
node _harness/probe_boss3.ts > _harness\scratch\tp\T0\probe_boss3.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_boss3.log
node _harness/probe_map.ts > _harness\scratch\tp\T0\probe_map.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_map.log
node _harness/probe_meta.ts > _harness\scratch\tp\T0\probe_meta.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_meta.log
node _harness/probe_endless.ts > _harness\scratch\tp\T0\probe_endless.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_endless.log
node _harness/probe_icons.ts > _harness\scratch\tp\T0\probe_icons.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_icons.log
node _harness/probe_gatekeepers.ts > _harness\scratch\tp\T0\probe_gatekeepers.log 2>&1
echo exit %ERRORLEVEL% >> _harness\scratch\tp\T0\probe_gatekeepers.log
echo done > _harness\scratch\tp\T0\after.done
