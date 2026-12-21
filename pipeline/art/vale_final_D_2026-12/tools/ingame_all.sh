#!/bin/bash
# in-game captures in Edge, one at a time: every fighter x catalog tag. usage: bash tools/ingame_all.sh [fid...]
cd "$(dirname "$0")/.."; export PYTHONIOENCODING=utf-8 CMP_CASTS=1 CMP_WALK=2
for f in ${@:-vashil tunlan rishal}; do for w in old fdb fd1 fd2; do
  python -I tools/compare_shots.py $f $w > logs/ingame_${f}_$w.txt 2>&1; echo "$f $w rc=$? $(tail -1 logs/ingame_${f}_$w.txt)"
done; done
