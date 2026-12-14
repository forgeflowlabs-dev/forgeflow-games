#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/G/bat2
S=$O/summary_pg.txt
: > $S
for k in 1 2 3; do s=$(date +%s); python _harness/playtest_gate.py --no-serve --out-dir $O/pg$k > $O/playtest_gate_$k.log 2>&1; echo "playtest_gate run $k exit $? ($(( $(date +%s)-s )) s)" >> $S; done
echo "pg done $(date -Is)" >> $S
