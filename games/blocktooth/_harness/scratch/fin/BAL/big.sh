#!/bin/bash
# usage: big.sh TAG "ENV" [noq] -> mxb_TAG_{fresh,full}.txt (5 seeds) + bal_TAG_{P,Q}-human ; appends big_table.txt
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
B=_harness/scratch/fin/BAL
for m in fresh full; do
  env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/scratch/fin/BAL/matrix.ts _harness\scratch\fin\BAL\mxb_$1_$m.txt --meta $m --seeds 1337_7_99_1_2"
done
for s in P-human Q-human; do
  [ -f $B/bal_$1_$s.json ] || env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_balance.ts _harness\scratch\fin\BAL\bal_$1_$s.log --sets $s --json _harness\scratch\fin\BAL\bal_$1_$s.json"
done
mf=$(grep SUMMARY $B/mxb_$1_fresh.txt | sed -E 's/.*runs ([0-9]+) caps ([0-9]+) deaths ([0-9]+).*/\3\/\1 (caps \2)/')
mu=$(grep SUMMARY $B/mxb_$1_full.txt | sed -E 's/.*runs ([0-9]+) caps ([0-9]+) deaths ([0-9]+).*/\3\/\1 (caps \2)/')
ph=$(python -c "import json,collections;R=json.load(open('$B/bal_$1_P-human.json',encoding='utf8'));c=collections.Counter(r['titan'] for r in R if r['result']=='clear');print(sum(c.values()),[c[t] for t in ['molo','hearthback','voltkite','briarwick']])")
qh=$(python -c "import json,collections;R=json.load(open('$B/bal_$1_Q-human.json',encoding='utf8'));c=collections.Counter(r['titan'] for r in R if r['result']=='clear');print(sum(c.values()),[c[t] for t in ['molo','hearthback','voltkite','briarwick']])")
echo "$1 [$2] | bot deaths fresh $mf full $mu | P-human $ph | Q-human $qh" | tee -a $B/big_table.txt
