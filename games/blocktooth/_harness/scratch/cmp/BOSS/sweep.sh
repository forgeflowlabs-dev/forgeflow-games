#!/bin/bash
# sweep.sh <outdir> <tag> <envassign> <seed> <meta>  -- runs minhp with env knobs
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=$1; tag=$2; envs=$3; seed=$4; meta=$5; n=${tag}_${meta}_${seed}; s=$(date +%s)
env $envs node _harness/scratch/cmp/BOSS/minhp.ts $seed $meta > $G/$n.log 2>&1; rc=$?
echo "[$(date +%T)] $n $(( $(date +%s)-s ))s rc=$rc :: $(tail -n 1 $G/$n.log)" >> $G/summary.txt
