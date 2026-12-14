#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/partb/GATE/o4
mkdir -p $O
run(){ n=$1; shift; "$@" > $O/$n.txt 2>&1; echo "RC=$?" >> $O/$n.txt; }
for p in ai city combat econ titan upgrades ult evolutions boss3 map meta endless icons gatekeepers; do run $p node _harness/probe_$p.ts & done
wait
echo done > $O/wave4.done
