#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
for s in P-human P-bot Q-human; do
  cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_balance.ts _harness\scratch\tp\MERGE\bal_$s.log --sets $s --json _harness\scratch\tp\MERGE\bal_$s.json"
done
echo BALDONE >> _harness/scratch/tp/MERGE/g2_done.txt
