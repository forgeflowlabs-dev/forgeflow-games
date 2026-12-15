#!/bin/bash
# usage: mktree.sh <name>  -- snapshot repo src + bot harness into trees/<name>
R="/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"; H="$R/_harness/scratch/city/REBUILD"; T="$H/trees/$1"
rm -rf "$T"; mkdir -p "$T/_harness"
cp -r "$R/src" "$T/src"; cp "$R"/_harness/bot*.ts "$T/_harness/"
sed -e "s#'../../../../src/#'../src/#g" -e "s#'../../../bot.ts'#'./bot.ts'#g" "$H/dep.ts" > "$T/_harness/dep.ts"
echo "tree $T"
