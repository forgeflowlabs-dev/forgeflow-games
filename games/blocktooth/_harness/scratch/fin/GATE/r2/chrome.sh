#!/bin/bash
# Gate chrome battery, ONE chain (the box starves parallel Chrome while node sims run). Judge each by its own RESULT line.
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/fin/GATE/r2; O=$G/boot; P=$G/pt; S=$G/shots; F=$G/perf; mkdir -p $O $P $S $F
s() { echo "[$(date +%T)] $1 rc=$2 :: $(grep -E 'RESULT|VERDICT|GATE|PASS|FAIL' $3 | tail -n 2 | tr '\n' ' ' | cut -c1-260)" >> $G/csum.txt; }
for t in molo voltkite hearthback briarwick; do for b in grideast whitestacks lockwater; do
  python _harness/bootcheck.py --no-serve --wait 300 --titan $t --biome $b --report-dir $O --out-dir $O/$t-$b > $O/$t-$b.log 2>&1; s "boot $t/$b" $? $O/$t-$b.log
done; done
python _harness/playtest.py --no-serve --matrix --out-dir $P/matrix > $P/matrix.log 2>&1; s matrix $? $P/matrix.log
python _harness/playtest_v2.py --no-serve --require-all --out-dir $P/v2 > $P/v2.log 2>&1; s v2 $? $P/v2.log
python _harness/playtest_gate.py --no-serve --out-dir $P/gate1 > $P/gate1.log 2>&1; s gate1 $? $P/gate1.log
python _harness/playtest_gate.py --no-serve --out-dir $P/gate2 > $P/gate2.log 2>&1; s gate2 $? $P/gate2.log
python _harness/scratch/final/leakcheck.py --v2 1 --gate 1 --cine 1 > $P/leak.log 2>&1; s leak $? $P/leak.log
python _harness/shots.py --no-serve --out-dir $S > $S/shots.log 2>&1; s shots $? $S/shots.log
pf() { tag=$1; shift; python _harness/perfcheck.py --no-serve --report-dir $F "$@" > $F/$tag.log 2>&1; echo "[$(date +%T)] perf $tag rc=$? cpu=$(powershell -NoProfile -c '(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average') :: $(grep -E 'p99|RESULT' $F/$tag.log | tail -n 3 | tr '\n' ' ' | cut -c1-300)" >> $G/csum.txt; }
pf a --v2; pf b --boss parkade6 --enemies 150; pf c --gate c --enemies 150; pf d --gate d --enemies 150; pf e --gate e
pf fbriar --titan briarwick --kit briar; pf fvolt --titan voltkite --kit volt
echo "[$(date +%T)] CHROME DONE" >> $G/csum.txt
