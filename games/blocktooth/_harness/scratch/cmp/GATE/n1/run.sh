#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/cmp/GATE
cat $G/n1/queue.txt | xargs -P 6 -L 1 bash $G/job.sh $G/n1
echo "[$(date +%T)] NODE BATTERY n1 DONE" >> $G/n1/summary.txt
