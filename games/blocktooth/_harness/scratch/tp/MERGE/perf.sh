#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/tp/MERGE/perf; mkdir -p $O
run() { tag=$1; shift; for i in 1 2; do
  python _harness/perfcheck.py --no-serve --report-dir $O "$@" > $O/${tag}_$i.log 2>&1
  echo "$tag#$i rc=$? :: $(grep -E 'p99|RESULT|GATE|X ' $O/${tag}_$i.log | tail -n 4 | tr '\n' ' ' | cut -c1-400)" >> $O/summary.txt
done; }
run a --v2
run b --boss parkade6 --enemies 150
run c --gate c --enemies 150
run d --gate d --enemies 150
run e --gate e
run fbriar --titan briarwick --kit briar
run fvolt --titan voltkite --kit volt
echo DONE >> $O/summary.txt
