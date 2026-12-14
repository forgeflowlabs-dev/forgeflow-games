#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/C/perf
python _harness/scratch/g3/perfquiet.py --n 2 --max-tries 6 --budget 5400 --base http://localhost:5282/ --out $O --extra "--gate d --enemies 150" > $O/pq_d.log 2>&1
python _harness/scratch/g3/perfquiet.py --n 2 --max-tries 6 --budget 5400 --base http://localhost:5282/ --out $O --extra "--gate d --enemies 150 --prof" > $O/pq_d_prof.log 2>&1
python _harness/scratch/g3/perfquiet.py --n 2 --max-tries 6 --budget 5400 --base http://localhost:5282/ --out $O --extra "--gate d --enemies 150 --prof --prof-nogpu" > $O/pq_d_prof_nogpu.log 2>&1
echo DONE > $O/DONE
