#!/bin/bash
# usage: sweep.sh NAME 'JSON-overrides' [probe_vs args...]
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
D=_harness/scratch/bosshp/VS-BOSSHP/out
N=$1; J=$2; shift; shift
BT_VS_OVERRIDE="$J" node _harness/vs/probe_vs.ts --jobs ${JOBS:-8} --no-ttk --no-solo --no-det --json $D/$N.json "$@" > $D/$N.txt 2>&1
grep -E "^  (PASS|FAIL)|^           " $D/$N.txt | grep -v -i "determin\|integrity\|negative\|IDENTICAL\|clean" | head -30 > $D/$N.sum
