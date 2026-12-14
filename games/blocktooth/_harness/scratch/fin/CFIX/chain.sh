#!/bin/bash
G=$1; shift
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
for p in "$@"; do bash _harness/scratch/fin/CFIX/job.sh $G probes/probe_$p _harness/probe_$p.ts; done
