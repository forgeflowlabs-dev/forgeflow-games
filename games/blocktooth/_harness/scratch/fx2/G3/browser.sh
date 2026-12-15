#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/G3/bat
mkdir -p $O
S=$O/summary_browser.txt
: > $S
echo "start $(date -Is)" >> $S
for t in molo voltkite hearthback briarwick; do for b in grideast whitestacks lockwater; do
  python _harness/bootcheck.py --no-serve --titan $t --biome $b > $O/boot_${t}_${b}.log 2>&1; echo "bootcheck $t/$b exit $?" >> $S
done; done
s=$(date +%s); python _harness/playtest.py --no-serve --matrix > $O/playtest_matrix.log 2>&1; echo "playtest --matrix exit $? ($(( $(date +%s)-s )) s)" >> $S
s=$(date +%s); python _harness/playtest_v2.py --no-serve --require-all > $O/playtest_v2.log 2>&1; echo "playtest_v2 --require-all exit $? ($(( $(date +%s)-s )) s)" >> $S
for k in 1 2 3; do s=$(date +%s); python _harness/playtest_gate.py --no-serve --out-dir $O/pg$k > $O/playtest_gate_$k.log 2>&1; echo "playtest_gate run $k exit $? ($(( $(date +%s)-s )) s)" >> $S; done
s=$(date +%s); python _harness/scratch/final/leakcheck.py --no-serve --gate 1 > $O/leakcheck_gate.log 2>&1; echo "leakcheck --gate 1 exit $? ($(( $(date +%s)-s )) s)" >> $S
s=$(date +%s); python _harness/shots.py --no-serve --groups gates --out-dir $O/shots > $O/shots_gates.log 2>&1; echo "shots gates exit $? ($(( $(date +%s)-s )) s)" >> $S
echo "browser gates done $(date -Is)" >> $S
