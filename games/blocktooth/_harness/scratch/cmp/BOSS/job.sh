#!/bin/bash
# job.sh <outdir> <name> <script> [args...]; log ends with "exit N" -- judge by the probe's own tail
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=$1; shift; n=$1; shift; s=$(date +%s)
node "$@" > $G/$n.log 2>&1; rc=$?
echo "exit $rc" >> $G/$n.log
echo "[$(date +%T)] $n $(( $(date +%s)-s ))s rc=$rc :: $(grep -v '^exit' $G/$n.log | tail -n 1 | cut -c1-220)" >> $G/summary.txt
