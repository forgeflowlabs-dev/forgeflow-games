#!/bin/bash
# all in-game checks (Edge, local site): old / new / sk1 / sk2 per fighter, then panels. logs/cmp_<fid>_<tag>.txt
cd "$(dirname "$0")/.."
for f in kemdo nurrow odrum ulkro; do
  for t in old new sk1 sk2; do
    [ -f shots/ingame/cmp_${f}_${t}_cast_r_1.png ] && [ "$FORCE" != 1 ] && continue
    CMP_CASTS=1 python -I tools/compare_shots.py $f $t > logs/cmp_${f}_${t}.txt 2>&1; echo "$f $t $(tail -1 logs/cmp_${f}_${t}.txt)"
  done
  python -I tools/ingame_panel.py $f old new sk1 sk2 --zoom; python -I tools/ingame_panel.py $f old new sk1 sk2
done
