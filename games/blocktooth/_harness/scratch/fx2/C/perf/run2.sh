#!/bin/bash
# fx2 C: (d) plain / --prof / --prof --prof-nogpu INTERLEAVED (same load windows), 2 rounds
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/C/perf
for r in 1 2; do
  for m in plain prof nogpu; do
    case $m in plain) X="--gate d --enemies 150";; prof) X="--gate d --enemies 150 --prof";; nogpu) X="--gate d --enemies 150 --prof --prof-nogpu";; esac
    mkdir -p $O/r${r}_$m
    python _harness/scratch/g3/perfquiet.py --n 1 --max-tries 3 --budget 2400 --base http://localhost:5282/ --out $O/r${r}_$m --extra "$X" > $O/r${r}_$m/pq.log 2>&1
    echo "r$r $m: $(tail -1 $O/r${r}_$m/pq.log)" >> $O/summary.txt
  done
done
echo DONE > $O/DONE
