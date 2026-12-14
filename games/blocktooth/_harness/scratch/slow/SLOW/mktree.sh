#!/bin/bash
# usage: mktree.sh <name> [srcdir]  -- snapshot src (default repo src) + bot harness + probe_balance + slow.ts into trees/<name>
R="/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"; H="$R/_harness/scratch/slow/SLOW"; T="$H/trees/$1"
S="${2:-$R/src}"
rm -rf "$T"; mkdir -p "$T/_harness"
cp -r "$S" "$T/src"; cp "$R"/_harness/bot*.ts "$R"/_harness/probe_balance.ts "$R"/_harness/probe_econ.ts "$T/_harness/"; cp "$H/slow.ts" "$T/_harness/"
echo "tree $T"
