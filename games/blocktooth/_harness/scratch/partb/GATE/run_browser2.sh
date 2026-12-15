#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/partb/GATE/br
B="--base http://localhost:5178/ --no-serve --headless"
r(){ n=$1; shift; echo "[$(date +%H:%M:%S)] START $n" >> $O/progress2.txt; "$@" > $O/$n.txt 2>&1; echo "RC=$?" >> $O/$n.txt; echo "[$(date +%H:%M:%S)] END $n $(tail -1 $O/$n.txt)" >> $O/progress2.txt; }
r r2_pt_bg python _harness/playtest.py $B --titan briarwick --biome grideast
r r2_v2 python _harness/playtest_v2.py $B
r r2_gate python _harness/playtest_gate.py $B
r r2_vs python _harness/vs/playtest_vs.py $B --fast-forward
r r2_portal python _harness/portal/portalcheck.py --headless --base http://localhost:5178/
echo ALLDONE >> $O/progress2.txt
