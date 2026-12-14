#!/bin/bash
# usage: sweep.sh LABEL "ENV=val ENV2=val" ... pairs; appends to sweep_table.txt
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
T=_harness/scratch/fin/BAL
while [ $# -ge 2 ]; do
  L=$1; E=$2; shift 2
  for m in fresh full; do
    env $E cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_sim.ts _harness\scratch\fin\BAL\sw_${L}_$m.log --det 2 --meta $m"
  done
  line="$L [$E]"
  for m in fresh full; do
    c=$(grep -E "^clears" $T/sw_${L}_$m.log | sed 's/ · timeouts.*//')
    d=$(awk '$10=="dead"{printf "%s/%s@%s,",$1,$2,$11}' $T/sw_${L}_$m.log)
    v=$(grep -cE "^  X " $T/sw_${L}_$m.log)
    g=$(grep -E "^GATE 2" $T/sw_${L}_$m.log | cut -c1-20)
    line="$line | $m: $c [$d] viol=$v $g"
  done
  echo "$line" | tee -a $T/sweep_table.txt
done
