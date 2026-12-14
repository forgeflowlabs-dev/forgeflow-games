#!/bin/bash
# usage: dmgs.sh TAG -> dmg_TAG_{fresh,full}.txt ; prints compact min-HP table
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth/_harness/scratch/fin/BAL"
for m in fresh full; do cmd //c "start /low /b /wait node dmg.ts --meta $m > dmg_$1_$m.txt 2>&1"; done
for m in fresh full; do echo "== $1 $m"; paste -d' ' - - - - < dmg_$1_$m.txt | awk '{r=$1" "$2" "$3; mh=""; for(i=1;i<=NF;i++){ if($i ~ /^main:[0-9]+%$/) mh=$i; if($i=="minHp") {mm=$(i+1)" "$(i+2)" "$(i+3)" "$(i+4)" "$(i+5)" "$(i+6)" "$(i+7)} } print r, "taken", $8, "| minHp", mm}'; done
