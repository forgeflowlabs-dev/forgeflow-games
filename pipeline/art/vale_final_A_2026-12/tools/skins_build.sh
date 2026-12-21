#!/bin/sh
# vale_final_A: recolour -> skin GLB -> Edge renders (front/back/q34/face/lobby) for the given skin ids
# usage: sh tools/skins_build.sh <skin_id> ... (run from the vale_final_A_2026-12 folder)
set -e
export PYTHONIOENCODING=utf-8
python -I tools/skin_recolor.py "$@"
for sid in "$@"; do
  fid=${sid%%_*}
  node tools/skin_variant.mjs build ../vale_meshy_fighters_A/build/_${fid}_v5a/${fid}_2k.glb build/_skins/$fid/$sid $sid.glb
  python -I tools/render_views.py $sid.glb new_$sid --clipsfrom ../vale_meshy_fighters_A/build/_${fid}_v5a/${fid}_2k.glb
done
