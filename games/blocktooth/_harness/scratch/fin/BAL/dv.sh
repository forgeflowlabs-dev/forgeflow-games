#!/bin/bash
# usage: dv.sh TAG "ENV" -> mx_TAG.txt ; if caps 0 -> bal_TAG_P-human.log ; appends dv_table.txt
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
B=_harness/scratch/fin/BAL
env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/scratch/fin/BAL/matrix.ts _harness\scratch\fin\BAL\mx_$1.txt --meta fresh"
m=$(grep SUMMARY $B/mx_$1.txt)
caps=$(echo "$m" | sed -E 's/.*caps ([0-9]+).*/\1/')
p="(P-human skipped: caps>0)"
if [ "$caps" = "0" ]; then
  env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_balance.ts _harness\scratch\fin\BAL\bal_$1_P-human.log --sets P-human --json _harness\scratch\fin\BAL\bal_$1_P-human.json"
  p=$(grep -E "B1 clears|B11" $B/bal_$1_P-human.log | awk '{print $2, $(NF-3), $(NF-2)}' | tr '\n' ';')
fi
echo "$1 [$2] | $m | $p" | tee -a $B/dv_table.txt
