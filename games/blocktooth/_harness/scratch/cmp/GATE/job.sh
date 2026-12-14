#!/bin/bash
# job.sh <outdir> <name> <node args...>; log ends "exit N"; summary line = the probe's own last line
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
D=$1; n=$2; shift 2; s=$(date +%s)
node "$@" > $D/$n.log 2>&1; rc=$?
echo "exit $rc" >> $D/$n.log
echo "[$(date +%T)] $n $(( $(date +%s)-s ))s rc=$rc :: $(grep -v '^exit' $D/$n.log | tail -n 1 | cut -c1-260)" >> $D/summary.txt
