#!/bin/bash
# one Chrome at a time; each step logs its own tail; R=<outdir>
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/cmp/GATE; R=${R:-$G/c1}; mkdir -p $R/boot $R/pt $R/shots $R/perf
s() { echo "[$(date +%T)] $1 rc=$2 :: $(tail -n 3 $3 | tr '\n' ' ' | cut -c1-300)" >> $R/summary.txt; }
STEPS=${STEPS:-boot matrix v2 gate1 gate2 leak shots perf}   # shots default groups include titanpass
for st in $STEPS; do case $st in
 boot) for t in molo voltkite hearthback briarwick; do for b in grideast whitestacks lockwater; do
   python _harness/bootcheck.py --no-serve --wait 300 --titan $t --biome $b --report-dir $R/boot --out-dir $R/boot/$t-$b > $R/boot/$t-$b.log 2>&1; s "boot $t $b" $? $R/boot/$t-$b.log; done; done;;
 matrix) python _harness/playtest.py --no-serve --matrix --out-dir $R/pt/matrix > $R/pt/matrix.log 2>&1; s matrix $? $R/pt/matrix.log;;
 v2) python _harness/playtest_v2.py --no-serve --require-all --out-dir $R/pt/v2 > $R/pt/v2.log 2>&1; s v2 $? $R/pt/v2.log;;
 gate1) python _harness/playtest_gate.py --no-serve --out-dir $R/pt/gate1 > $R/pt/gate1.log 2>&1; s gate1 $? $R/pt/gate1.log;;
 gate2) python _harness/playtest_gate.py --no-serve --out-dir $R/pt/gate2 > $R/pt/gate2.log 2>&1; s gate2 $? $R/pt/gate2.log;;
 leak) python _harness/scratch/final/leakcheck.py --no-serve --report-dir $R/pt --v2 1 --gate 1 --cine 1 > $R/pt/leak.log 2>&1; s leak $? $R/pt/leak.log;;
 shots) python _harness/shots.py --no-serve --report-dir $R/shots --out-dir $R/shots/all > $R/shots/all.log 2>&1; s shots_all $? $R/shots/all.log;;
 titanpass) python _harness/shots.py --no-serve --groups titanpass --report-dir $R/shots --out-dir $R/shots/titanpass > $R/shots/titanpass.log 2>&1; s shots_titanpass $? $R/shots/titanpass.log;;
 perf) python _harness/perfcheck.py --no-serve --report-dir $R/perf > $R/perf/perf.log 2>&1; s perf $? $R/perf/perf.log;;
esac; done
echo "[$(date +%T)] CHROME CHAIN DONE ($STEPS)" >> $R/summary.txt
