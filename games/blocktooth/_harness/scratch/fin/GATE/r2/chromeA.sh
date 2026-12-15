#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/fin/GATE/r2; O=$G/boot
for t in molo voltkite hearthback briarwick; do for b in grideast whitestacks lockwater; do
  python _harness/bootcheck.py --no-serve --titan $t --biome $b --report-dir $O --out-dir $O/$t-$b > $O/$t-$b.log 2>&1
  echo "[$(date +%T)] boot $t $b rc=$? :: $(tail -n 2 $O/$t-$b.log | tr '\n' ' ' | cut -c1-240)" >> $G/summary.txt
done; done
echo "[$(date +%T)] CHROME-A DONE" >> $G/summary.txt
