#!/bin/bash
# usage: balh.sh TAG "ENV" [SETS]  -> bal_TAG_SET.log
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
S=${3:-P-human}
for s in $(echo $S | tr ',' ' '); do
env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_balance.ts _harness\scratch\fin\BAL\bal_$1_$s.log --sets $s --json _harness\scratch\fin\BAL\bal_$1_$s.json"
grep -E "B1 |B11|B3 |B4 " _harness/scratch/fin/BAL/bal_$1_$s.log | grep -v "PASS" | cut -c1-120
grep -E "B11|B1 clears" _harness/scratch/fin/BAL/bal_$1_$s.log | cut -c1-120
done
