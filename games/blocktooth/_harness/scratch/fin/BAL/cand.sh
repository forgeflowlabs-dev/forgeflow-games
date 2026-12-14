#!/bin/bash
# usage: cand.sh TAG "ENV" -> boss3_TAG.txt, sw_TAG_{fresh,full}.log (GATE2), bal_TAG_{P,Q}-human ; appends cand_table.txt
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
B=_harness/scratch/fin/BAL
env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_boss3.ts _harness\scratch\fin\BAL\boss3_$1.txt"
g=$($B/sweep.sh $1 "$2" | tail -1 | sed 's/.*\] | //')
for s in P-human Q-human; do
  env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_balance.ts _harness\scratch\fin\BAL\bal_$1_$s.log --sets $s --json _harness\scratch\fin\BAL\bal_$1_$s.json"
done
bs=$(grep -E "takes .* % of the titan" $B/boss3_$1.txt | sed -E 's/.*(voltkite|molo): while the till is open it takes ([0-9.]+) %.*/\1 \2/' | tr '\n' ' '; tail -2 $B/boss3_$1.txt | head -1)
p=$(grep -E "B1 clears|B11" $B/bal_$1_P-human.log | sed -E 's/.*\] ([a-z]+) .* ([0-9]+\/[0-9]+) .*/\1 \2/' | tr '\n' ' ')
f=$(grep -hE "FAIL" $B/bal_$1_P-human.log $B/bal_$1_Q-human.log | sed -E 's/  \[(.)-human\] ([a-z]+) +(B[0-9]+ [^ ]+ [^ ]+( [^ ]+)?) +FAIL +(.*)/\1:\2 \3 \5/' | cut -c1-60 | tr '\n' ';')
echo "$1 [$2] | boss3 $bs | $g | P-human $p | FAILS $f" | tee -a $B/cand_table.txt
