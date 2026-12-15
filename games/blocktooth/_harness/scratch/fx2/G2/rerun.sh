#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/G2/bat3
mkdir -p $O
S=$O/summary.txt
: > $S
echo "start $(date -Is)" >> $S
s=$(date +%s); python _harness/playtest_v2.py --no-serve --require-all > $O/playtest_v2.log 2>&1; echo "playtest_v2 --require-all exit $? ($(( $(date +%s)-s )) s)" >> $S
for k in 1 2 3; do s=$(date +%s); python _harness/playtest_gate.py --no-serve --out-dir $O/pg$k > $O/playtest_gate_$k.log 2>&1; echo "playtest_gate run $k exit $? ($(( $(date +%s)-s )) s)" >> $S; done
echo "rerun done $(date -Is)" >> $S
