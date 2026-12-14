#!/bin/bash
# usage: sweep.sh NAME 'JSON-overrides' [probe_vs args...]
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
N=$1; J=$2; shift; shift
BT_VS_OVERRIDE="$J" node _harness/vs/probe_vs.ts --jobs 8 --no-ttk --no-solo --no-det --json _harness/scratch/partb/GATE/out/$N.json "$@" > _harness/scratch/partb/GATE/out/$N.txt 2>&1
grep -E "^  (PASS|FAIL)|^           " _harness/scratch/partb/GATE/out/$N.txt | grep -v -i "determin\|integrity\|negative\|IDENTICAL\|clean" | head -30 > _harness/scratch/partb/GATE/out/$N.sum
