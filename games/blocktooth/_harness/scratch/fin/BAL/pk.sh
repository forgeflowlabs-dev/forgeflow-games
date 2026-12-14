#!/bin/bash
# usage: pk.sh TAG "ENV" -> boss3_TAG.txt + bal_TAG_ge.log (P-human grideast only)
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
B=_harness/scratch/fin/BAL
env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_boss3.ts _harness\scratch\fin\BAL\boss3_$1.txt"
env $2 cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_balance.ts _harness\scratch\fin\BAL\bal_$1_ge.log --sets P-human --biomes grideast --json _harness\scratch\fin\BAL\bal_$1_ge.json"
s=$(grep -E "takes .* % of the titan" $B/boss3_$1.txt | sed -E 's/.*(voltkite|molo|hearthback|briarwick): while the till is open it takes ([0-9.]+) %.*/\1 \2/' | tr '\n' ' ')
r=$(tail -2 $B/boss3_$1.txt | head -1)
c=$(python -c "import json;R=json.load(open('$B/bal_$1_ge.json',encoding='utf8'));import collections;c=collections.Counter(r['titan'] for r in R if r['result']=='clear');print(sum(c.values()),'/',len(R),dict(c))")
t=$(grep -E "B6 parkade6 TTK|B4 parkade6" $B/bal_$1_ge.log | awk '{print $2,$3,$5,$6,$7}' | tr '\n' ';')
echo "$1 [$2] | boss3: $s $r | P-human grideast clears $c | $t" | tee -a $B/pk_table.txt
