#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
D=_harness/scratch/fx2/C/s3b
for i in $(seq -w 11 16); do
  timeout 400 python _harness/playtest_gate.py --base http://localhost:5282/ --no-serve --steps 3 --out-dir $D/shots_$i > $D/ten_$i.log 2>&1
  echo "run $i $(date +%H:%M): $(grep 'PLAYTEST_GATE:' $D/ten_$i.log) :: $(grep -o 'gates.pressure [0-9] (max [0-9]; ignoredS [0-9.]*' $D/ten_$i.log | head -1) :: $(grep -o 'gateReposition ×[0-9]*' $D/ten_$i.log | head -1) :: $(grep -o "engagedS [0-9.]*$" $D/ten_$i.log | head -1) :: $(grep -o "titan hits on the rig.*" $D/ten_$i.log | cut -c1-400)" >> $D/summary_extra.txt
done
echo DONE >> $D/summary_extra.txt
