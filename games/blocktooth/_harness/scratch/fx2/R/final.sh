#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/R/final2
mkdir -p $O
S=$O/summary.txt
: > $S
echo "start $(date -Is)" >> $S
npx tsc --noEmit -p tsconfig.json > $O/tsc.log 2>&1; echo "tsc exit $? ($(wc -l < $O/tsc.log) lines)" >> $S
node _harness/probe_gatekeepers.ts > $O/p_gatekeepers.log 2>&1 &
PG=$!
for m in fresh full; do s=$(date +%s); node _harness/probe_sim.ts --det 2 --meta $m > $O/g2_$m.log 2>&1; echo "probe_sim --det 2 --meta $m exit $? ($(( $(date +%s)-s )) s) :: $(grep -E '^clears' $O/g2_$m.log) :: $(grep -E '^GATE 2' $O/g2_$m.log)" >> $S; done
for p in ai city combat econ titan upgrades ult evolutions boss3 map meta endless icons; do s=$(date +%s); node _harness/probe_$p.ts > $O/p_$p.log 2>&1; echo "probe_$p exit $? ($(( $(date +%s)-s )) s)" >> $S; done
wait $PG; echo "probe_gatekeepers exit $? :: $(grep -E 'checks ·' $O/p_gatekeepers.log)" >> $S
echo "node gates done $(date -Is)" >> $S
