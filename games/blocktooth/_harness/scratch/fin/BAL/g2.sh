#!/bin/bash
# usage: g2.sh TAG -> BAL/g2_TAG_{fresh,full}.log (sequential, low priority)
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
for m in fresh full; do
  cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_sim.ts _harness\scratch\fin\BAL\g2_$1_$m.log --det 2 --meta $m"
done
for m in fresh full; do echo "== $1 $m"; grep -E "^clears|GATE 2|^  X" _harness/scratch/fin/BAL/g2_$1_$m.log; done
