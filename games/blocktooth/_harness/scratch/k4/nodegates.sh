#!/bin/bash
# K4 final battery, node half (no server). One process at a time.
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/k4
S=$O/nodegates_summary.txt
: > $S
echo "start $(date -Is) HEAD $(git rev-parse --short HEAD)" >> $S
s=$(date +%s); npx tsc --noEmit -p tsconfig.json > $O/tsc.log 2>&1; echo "tsc exit $? ($(wc -l < $O/tsc.log) lines, $(( $(date +%s)-s )) s)" >> $S
s=$(date +%s); node _harness/probe_sim.ts --det 2 --meta fresh > $O/g2_fresh.log 2>&1; echo "g2 fresh exit $? ($(( $(date +%s)-s )) s)" >> $S
s=$(date +%s); node _harness/probe_sim.ts --det 2 --meta full > $O/g2_full.log 2>&1; echo "g2 full exit $? ($(( $(date +%s)-s )) s)" >> $S
for n in ai city combat econ titan upgrades ult evolutions boss3 map meta endless icons gatekeepers; do
  s=$(date +%s); node _harness/probe_$n.ts > $O/p_$n.txt 2>&1; echo "probe_$n exit $? ($(( $(date +%s)-s )) s)" >> $S
done
echo "DONE $(date -Is)" >> $S
