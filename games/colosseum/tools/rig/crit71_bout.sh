#!/bin/sh
# v71 critic: one bout by real input. sh crit71_bout.sh <tag> <mode> <seconds> <nbursts> "<click1>" ["<click2>" ...]
# Clicks the given buttons (real mouse), photographs the screen (screencast bursts, ~3 fps, 60 s each, in the
# background) and plays the bout with own2_live (real keys). Output: shots/v71/critic/<tag>/
cd "$(dirname "$0")"
TAG=$1; MODE=$2; SECS=$3; NB=$4; shift 4
D=shots/v71/critic/$TAG; mkdir -p $D
for c in "$@"; do node own_drive.mjs --port=9334 click "$c" 900 >> $D/clicks.txt; done
( i=0; while [ $i -lt $NB ]; do node own_drive.mjs --port=9334 burst $D/b$i 180 16 f > $D/burst$i.txt 2>&1; i=$((i+1)); done ) &
BP=$!
node own2_live.mjs --port=9334 --mode=$MODE --seconds=$SECS --seed=$(date +%s) --out=../../v71/critic/$TAG/live.json > $D/live.txt 2>&1
wait $BP
node own_drive.mjs --port=9334 errs > $D/errs.txt
cat $D/live.txt | head -c 1500; echo; cat $D/errs.txt | head -c 600
