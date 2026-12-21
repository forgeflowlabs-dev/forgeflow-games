#!/bin/bash
# 2026-12-17 in-game round in Edge: captures (old / rc [/ rcc for ardit]) then perf runs, one browser at a time
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_pilot_2026-12"
export PYTHONIOENCODING=utf-8 CMP_CASTS=1 CMP_WALK=2
for fw in "ardit old" "ardit rc" "ardit rcc" "lisvel old" "lisvel rc" "dunsom old" "dunsom rc"; do
  set -- $fw
  python -I tools/compare_shots.py $1 $2 > build/_log_cmp_$1_$2.txt 2>&1; echo "cmp $1 $2 rc=$?"
done
for t in old rc; do python -I tools/perf_fray.py $t 20 > build/_log_perf_edge_$t.txt 2>&1; echo "perf $t rc=$?"; cp build/_perf_$t.json build/_perf_edge_$t.json; done
