#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/cmp/GATE
cat $G/n3/queue.txt | xargs -P 6 -L 1 bash $G/job.sh $G/n3
echo "[$(date +%T)] NODE BATTERY n3 DONE" >> $G/n3/summary.txt
