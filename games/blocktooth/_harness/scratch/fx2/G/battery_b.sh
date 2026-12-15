#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/G/bat22
mkdir -p $O
S=$O/summary.txt
: > $S
echo "start $(date -Is)" >> $S
npx tsc --noEmit -p tsconfig.json > $O/tsc.log 2>&1; echo "tsc exit $? ($(wc -l < $O/tsc.log) lines)" >> $S
for m in fresh full; do s=$(date +%s); node _harness/probe_sim.ts --det 2 --meta $m > $O/g2_$m.log 2>&1; echo "probe_sim --det 2 --meta $m exit $? ($(( $(date +%s)-s )) s) :: $(grep -E '^GATE 2' $O/g2_$m.log)" >> $S; done
for p in ai city combat econ titan upgrades ult evolutions boss3 map meta endless icons gatekeepers; do s=$(date +%s); node _harness/probe_$p.ts > $O/p_$p.log 2>&1; echo "probe_$p exit $? ($(( $(date +%s)-s )) s)" >> $S; done
echo "node gates done $(date -Is)" >> $S
