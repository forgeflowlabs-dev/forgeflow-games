#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
for i in $(seq -w 11 16); do
  timeout 400 python _harness/playtest_gate.py --base http://localhost:5282/ --steps 3 --out-dir _harness/scratch/fx2/C/s3/shots_$i > _harness/scratch/fx2/C/s3/ten_$i.log 2>&1
  echo "run $i: $(grep 'PLAYTEST_GATE:' _harness/scratch/fx2/C/s3/ten_$i.log)" >> _harness/scratch/fx2/C/s3/extra_summary.txt
done
echo DONE >> _harness/scratch/fx2/C/s3/extra_summary.txt
