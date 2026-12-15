#!/bin/bash
# gk.sh <outdir> <tag> <envassign> <only>  -- probe_gatekeepers via gkwrap with knobs
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=$1; tag=$2; envs=$3; only=$4; n=gk_${tag}; s=$(date +%s)
if [ -n "$only" ]; then env $envs node _harness/scratch/cmp/BOSS/gkwrap.ts --only $only > $G/$n.log 2>&1; else env $envs node _harness/scratch/cmp/BOSS/gkwrap.ts > $G/$n.log 2>&1; fi; rc=$?
echo "[$(date +%T)] $n $(( $(date +%s)-s ))s rc=$rc :: $(grep 'checks ·' $G/$n.log | tail -1) :: $(grep 'home STENCIL-1 × molo: tells landed' $G/$n.log | cut -c1-90)" >> $G/summary.txt
