#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/cmp/GATE
cat $G/n2/queue.txt | xargs -P 6 -L 1 bash $G/job.sh $G/n2
echo "[$(date +%T)] NODE BATTERY n2 DONE" >> $G/n2/summary.txt
