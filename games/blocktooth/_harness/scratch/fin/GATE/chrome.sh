#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/fin/GATE; O=$G/boot; P=$G/pt; mkdir -p $O $P
st() { echo "[$(date +%T)] $*" >> $G/STATUS.txt; }
st "chrome battery start"
for t in molo voltkite hearthback briarwick; do for b in grideast whitestacks lockwater; do
  python _harness/bootcheck.py --no-serve --titan $t --biome $b --report-dir $O --out-dir $O/$t-$b > $O/$t-$b.log 2>&1
  echo "$t $b rc=$? :: $(tail -n 2 $O/$t-$b.log | tr '\n' ' ' | cut -c1-240)" >> $O/summary.txt
done; done
st "bootcheck done: $(grep -c 'rc=0' $O/summary.txt)/12 rc=0"
python _harness/playtest.py --matrix --out-dir $P > $P/matrix.log 2>&1; st "playtest matrix rc=$? :: $(tail -n 2 $P/matrix.log | tr '\n' ' ' | cut -c1-200)"
python _harness/playtest_v2.py --require-all --out-dir $P > $P/v2.log 2>&1; st "playtest_v2 rc=$? :: $(tail -n 2 $P/v2.log | tr '\n' ' ' | cut -c1-200)"
python _harness/playtest_gate.py --out-dir $P > $P/gate1.log 2>&1; st "playtest_gate#1 rc=$? :: $(tail -n 2 $P/gate1.log | tr '\n' ' ' | cut -c1-200)"
python _harness/playtest_gate.py --out-dir $P > $P/gate2.log 2>&1; st "playtest_gate#2 rc=$? :: $(tail -n 2 $P/gate2.log | tr '\n' ' ' | cut -c1-200)"
python _harness/scratch/final/leakcheck.py --v2 1 --gate 1 --cine 1 > $P/leak.log 2>&1; st "leakcheck rc=$? :: $(tail -n 3 $P/leak.log | tr '\n' ' ' | cut -c1-300)"
st "CHROME DONE"
