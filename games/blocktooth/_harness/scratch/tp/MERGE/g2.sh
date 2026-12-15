#!/bin/bash
# usage: g2.sh TAG  -> MERGE/g2_TAG_fresh.log, g2_TAG_full.log (sequential, low priority)
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
for m in fresh full; do
  cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_sim.ts _harness\scratch\tp\MERGE\g2_$1_$m.log --det 2 --meta $m"
done
echo "G2DONE $1" >> _harness/scratch/tp/MERGE/g2_done.txt
