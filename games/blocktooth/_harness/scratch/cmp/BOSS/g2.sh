#!/bin/bash
# g2.sh <outdir> <tag> <envassign> <meta> [seed]  -- GATE 2 (probe_sim via simwrap, --det 1) with knobs
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=$1; tag=$2; envs=$3; m=$4; seed=${5:-1337}; n=g2_${tag}_${m}_${seed}; s=$(date +%s)
env $envs node _harness/scratch/cmp/BOSS/simwrap.ts --det 1 --meta $m --seed $seed --quiet > $G/$n.log 2>&1; rc=$?
echo "[$(date +%T)] $n $(( $(date +%s)-s ))s rc=$rc :: $(grep '^clears' $G/$n.log | cut -c1-80) :: $(grep '  X ' $G/$n.log | tr '\n' '|' | cut -c1-250)" >> $G/summary.txt
