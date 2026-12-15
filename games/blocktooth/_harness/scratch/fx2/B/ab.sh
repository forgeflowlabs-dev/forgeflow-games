#!/bin/bash
S=/c/Users/TestRun/AppData/Local/Temp/claude/C--Users-TestRun-Claude-Claw/90494ede-f2e5-4eca-90f6-c7876a4b3b71/scratchpad/bm
O="/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth/_harness/scratch/fx2/B"
for v in L H; do for m in fresh full; do (cd $S/$v && node _harness/probe_sim.ts --det 2 --meta $m > "$O/ab_${v}_$m.txt" 2>&1; echo "exit $?" >> "$O/ab_${v}_$m.txt") & done; done
wait; echo AB DONE
