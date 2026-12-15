#!/bin/bash
# usage: sweep.sh RELOUT [probe names...]   (RELOUT relative to games/blocktooth, forward slashes)
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
OUT="$1"; shift
mkdir -p "$OUT"
WOUT=$(printf '%s' "$OUT" | tr '/' '\\')
PROBES="$@"
[ -z "$PROBES" ] && PROBES="ai city combat econ titan upgrades ult evolutions boss3 map meta endless icons gatekeepers"
for p in $PROBES; do
  s=$(date +%s)
  cmd //c "start /low /b /wait node _harness/probe_$p.ts > $WOUT\\probe_$p.log 2>&1"
  e=$(date +%s)
  echo "$p $((e-s))s :: $(tail -n 3 "$OUT/probe_$p.log" | tr '\n' ' ' | cut -c1-260)" >> "$OUT/summary.txt"
done
echo DONE >> "$OUT/summary.txt"
