#!/bin/bash
J=_harness/scratch/fin/GATE/r2/job.sh
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
for p in "$@"; do bash $J probes/probe_$p _harness/probe_$p.ts; done
