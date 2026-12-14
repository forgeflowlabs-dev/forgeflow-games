#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/B
run() { local n=$1; shift; local s=$(date +%s); "$@" > $O/r3_$n.txt 2>&1; echo "exit $? $(( $(date +%s)-s )) s" >> $O/r3_$n.txt; }
run g2_fresh node _harness/probe_sim.ts --det 2 --meta fresh &
run g2_full node _harness/probe_sim.ts --det 2 --meta full &
run boss3 node _harness/probe_boss3.ts &
run gatekeepers node _harness/probe_gatekeepers.ts &
wait
echo "BAT3 DONE $(date)" > $O/r3_done.txt
