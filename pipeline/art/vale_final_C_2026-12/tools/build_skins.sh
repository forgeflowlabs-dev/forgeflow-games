#!/bin/bash
# recolour -> skin GLB (mesh + skeleton, no clips) -> Edge turnaround with the base clips. usage: bash tools/build_skins.sh <skin_id> ...
cd "$(dirname "$0")/.."
RC=../vale_meshy_fighters_C/build
for sid in "$@"; do
  fid=${sid%%_*}
  python -I tools/skin_recolor_c.py $sid > logs/recolor_$sid.txt 2>&1 || { echo "recolor FAIL $sid"; cat logs/recolor_$sid.txt; continue; }
  node tools/skin_variant.mjs build $RC/_${fid}_v5a/${fid}_2k.glb build/_skins/$fid/$sid $sid.glb > logs/variant_$sid.txt 2>&1 || { echo "variant FAIL $sid"; continue; }
  python -I tools/views.py shots/skin_$sid.png $sid.glb $RC/_${fid}_v5a/${fid}_2k.glb > logs/views_$sid.txt 2>&1
  echo "$sid $(tail -1 logs/variant_$sid.txt)"
done
