#!/bin/bash
# job.sh <name> <VK spec> <titans> <seeds>  -> runs/<name>.log + runs/<name>.json
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
D=_harness/scratch/cmp/VOLT; mkdir -p $D/runs; n=$1; s=$(date +%s)
VK="$2" node $D/vb.ts --sets P-human --titans $3 --seeds $4 --json $D/runs/$n.json > $D/runs/$n.log 2>&1; rc=$?
echo "exit $rc" >> $D/runs/$n.log
echo "[$(date +%T)] $n $(( $(date +%s)-s ))s rc=$rc :: $(grep -v '^exit' $D/runs/$n.log | tail -n 1 | cut -c1-200)" >> $D/runs/summary.txt
