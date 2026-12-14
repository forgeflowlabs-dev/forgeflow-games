#!/bin/sh
# usage: freeze.sh <name>  -> snapshot of src + _harness/*.ts|py + package.json under fx2/A/<name>
G="/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
D="$G/_harness/scratch/fx2/A/$1"
rm -rf "$D"; mkdir -p "$D/_harness"
cp -r "$G/src" "$D/src"; cp "$G/package.json" "$D/"; cp "$G"/_harness/*.ts "$D/_harness/" 2>/dev/null
[ -f "$G/tsconfig.json" ] && cp "$G/tsconfig.json" "$D/"
echo "$D"
