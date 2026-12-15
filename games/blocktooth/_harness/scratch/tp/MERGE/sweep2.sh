#!/bin/bash
# usage: sweep2.sh RELOUT [probe names...]   (RELOUT relative to games/blocktooth); each log ends with "exit N"
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
OUT="$1"; shift
mkdir -p "$OUT"
WOUT=$(printf '%s' "$OUT" | tr '/' '\')
PROBES="$@"
[ -z "$PROBES" ] && PROBES="ai city combat econ titan upgrades ult evolutions boss3 map meta endless icons gatekeepers"
for p in $PROBES; do
  s=$(date +%s)
  cmd //c "start /low /b /wait cmd /c _harness\scratch\tp\MERGE\runp.cmd _harness/probe_$p.ts $WOUT\probe_$p.log"
  e=$(date +%s)
  echo "$p $((e-s))s :: $(tail -n 3 "$OUT/probe_$p.log" | tr '\n' ' ' | cut -c1-260)" >> "$OUT/summary.txt"
done
echo DONE >> "$OUT/summary.txt"
