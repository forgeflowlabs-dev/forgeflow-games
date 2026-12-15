#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/fin/GATE/r2; P=$G/pt
s() { echo "[$(date +%T)] $1 rc=$2 :: $(tail -n 2 $3 | tr '\n' ' ' | cut -c1-240)" >> $G/summary.txt; }
python _harness/playtest.py --no-serve --matrix --out-dir $P/matrix > $P/matrix.log 2>&1; s matrix $? $P/matrix.log
python _harness/playtest_v2.py --no-serve --require-all --out-dir $P/v2 > $P/v2.log 2>&1; s v2 $? $P/v2.log
python _harness/playtest_gate.py --no-serve --out-dir $P/gate1 > $P/gate1.log 2>&1; s gate1 $? $P/gate1.log
python _harness/playtest_gate.py --no-serve --out-dir $P/gate2 > $P/gate2.log 2>&1; s gate2 $? $P/gate2.log
python _harness/scratch/final/leakcheck.py --v2 1 --gate 1 --cine 1 > $P/leak.log 2>&1; s leak $? $P/leak.log
echo "[$(date +%T)] CHROME-B DONE" >> $G/summary.txt
