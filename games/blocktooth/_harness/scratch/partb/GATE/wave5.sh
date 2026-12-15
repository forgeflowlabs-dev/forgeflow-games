#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/partb/GATE/o5
mkdir -p $O
for s in P-human P-bot Q-human; do for t in molo voltkite hearthback briarwick; do
 ( node _harness/probe_balance.ts --sets $s --titans $t --json $O/${s}_${t}.json > $O/${s}_${t}.txt 2>&1; echo "RC=$?" >> $O/${s}_${t}.txt ) &
done; done
wait
echo done > $O/wave5.done
