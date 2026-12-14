#!/bin/bash
# usage: [BT_ROOT=dir] hm.sh NAME 'JSON-overrides' [probe_vs args...]   (FIXHIGH sweep; human-seat variants pass --human 0 --human-driver solo|idle)
R="${BT_ROOT:-C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth}"
OUT="C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth/_harness/scratch/partb/FIXHIGH"
cd "$R"
N=$1; J=$2; shift; shift
BT_VS_OVERRIDE="$J" node _harness/vs/probe_vs.ts --no-ttk --no-solo --no-det --out-dir "$OUT/runs" --json "$OUT/out/$N.json" "$@" > "$OUT/out/$N.txt" 2>&1
