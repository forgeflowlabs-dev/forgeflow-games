#!/bin/bash
# BAL final battery: every probe sequentially at low priority; outputs in BAL/final/<name>.txt, one line each in SUMMARY.txt
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
F=_harness/scratch/fin/BAL/final
W='_harness\scratch\fin\BAL\final\'
run() { # name probe args...
  local n=$1; shift; local p=$1; shift
  cmd //c "start /low /b /wait cmd /c _harness\\scratch\\tp\\MERGE\\runp.cmd _harness/$p ${W}${n}.txt $*"
  echo "== $n: $(grep -v '^exit' $F/$n.txt | grep -v '^\s*$' | tail -1 | cut -c1-200) | $(tail -1 $F/$n.txt)" | tee -a $F/SUMMARY.txt
}
only=${1:-all}
if [ "$only" = all ] || [ "$only" = core ]; then
  run g2_fresh probe_sim.ts --det 2 --meta fresh
  run g2_full probe_sim.ts --det 2 --meta full
  run gatekeepers probe_gatekeepers.ts
  run boss3 probe_boss3.ts
  run ai probe_ai.ts
fi
if [ "$only" = all ]; then
  for p in city combat econ titan upgrades ult evolutions map meta endless icons; do run $p probe_$p.ts; done
  run bal probe_balance.ts --json ${W}bal.json
fi
echo DONE >> $F/SUMMARY.txt
