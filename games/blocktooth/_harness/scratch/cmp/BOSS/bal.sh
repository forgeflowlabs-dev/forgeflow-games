#!/bin/bash
# bal.sh <outdir> <tag> <envassign> <titan>  -- P-human for one titan via balwrap (DIFF knobs from env)
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=$1; tag=$2; envs=$3; t=$4; n=${tag}_$t; s=$(date +%s)
env $envs node _harness/scratch/cmp/BOSS/balwrap.ts --sets P-human --titans $t --json $G/$n.json > $G/$n.log 2>&1; rc=$?
echo "[$(date +%T)] $n $(( $(date +%s)-s ))s rc=$rc :: $(grep 'B1 clears ' $G/$n.log | head -1 | cut -c1-120)" >> $G/summary.txt
