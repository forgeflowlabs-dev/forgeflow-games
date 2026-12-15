#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/partb/GATE/br3
B="--base http://localhost:5178/ --no-serve --headless"
r(){ n=$1; shift; echo "[$(date +%H:%M:%S)] START $n" >> $O/progress.txt; "$@" > $O/$n.txt 2>&1; echo "RC=$?" >> $O/$n.txt; echo "[$(date +%H:%M:%S)] END $n rc=$(tail -1 $O/$n.txt)" >> $O/progress.txt; }
i=0
for t in molo voltkite hearthback briarwick; do for b in grideast whitestacks lockwater; do i=$((i+1)); r boot_${t}_${b} python _harness/bootcheck.py $B --titan $t --biome $b --seed $i --seconds 10; done; done
r boot_vs python _harness/vs/bootcheck_vs.py $B
r boot_vs_menu python _harness/vs/bootcheck_vs.py $B --via-menu
r playtest_matrix python _harness/playtest.py $B --matrix
r playtest_v2 python _harness/playtest_v2.py $B
r playtest_gate python _harness/playtest_gate.py $B
r playtest_vs python _harness/vs/playtest_vs.py $B --fast-forward
r portalcheck python _harness/portal/portalcheck.py --headless --base http://localhost:5178/
r leakcheck python _harness/scratch/final/leakcheck.py $B
echo ALLDONE >> $O/progress.txt
