#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
L=_harness/scratch/cmp/VIEW/probes2
for p in upgrades evolutions icons meta; do
 ( t=$(date +%s); node _harness/probe_$p.ts > $L/probe_$p.log 2>&1; rc=$?; echo "exit $rc $(( $(date +%s)-t ))s" >> $L/probe_$p.log ) &
done; wait; echo ALLDONE
