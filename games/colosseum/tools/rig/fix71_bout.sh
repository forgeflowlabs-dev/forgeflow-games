#!/bin/sh
# v71 fixer: one bout by real input (copy of crit71_bout.sh writing under shots/v71/fixer/).
# sh fix71_bout.sh <tag> <mode> <seconds> <nbursts> "<click1>" ["<click2>" ...]
cd "$(dirname "$0")"
TAG=$1; MODE=$2; SECS=$3; NB=$4; shift 4
D=shots/v71/fixer/$TAG; mkdir -p $D
for c in "$@"; do node own_drive.mjs --port=9334 click "$c" 900 >> $D/clicks.txt; done
( i=0; while [ $i -lt $NB ]; do node own_drive.mjs --port=9334 burst $D/b$i 180 16 f > $D/burst$i.txt 2>&1; i=$((i+1)); done ) &
BP=$!
node own2_live.mjs --port=9334 --mode=$MODE --seconds=$SECS --seed=$(date +%s) --out=../../v71/fixer/$TAG/live.json > $D/live.txt 2>&1
wait $BP
node own_drive.mjs --port=9334 errs > $D/errs.txt
cat $D/live.txt | head -c 1500; echo; cat $D/errs.txt | head -c 600
