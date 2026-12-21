#!/bin/bash
# Rebuild every skin: recolour textures -> skin GLB (pilot skin_variant.mjs build) -> preview + integrity per fighter.
# usage: bash tools/build_skins.sh   (logs in logs/)
cd "$(dirname "$0")/.."; export PYTHONIOENCODING=utf-8
R=../vale_meshy_fighters_D/build
declare -A B=([vashil]=$R/_vashil_v5a/vashil_2k.glb [tunlan]=$R/_tunlan_v5c/tunlan_2k.glb [rishal]=$R/rishal/rishal_2k.glb)
python -I tools/recolor_d.py > logs/recolor.txt 2>&1 || { echo recolor FAIL; tail logs/recolor.txt; exit 1; }
: > logs/skin_build.txt
for s in vashil_chalkline vashil_first_bell tunlan_noon_fair tunlan_lamplit rishal_chalkline rishal_lamplit; do
  f=${s%%_*}; node tools/skin_variant.mjs build "${B[$f]}" build/_tex/$f/$s $s.glb >> logs/skin_build.txt 2>&1 || echo build FAIL $s
done
grep dropped logs/skin_build.txt
for f in vashil tunlan rishal; do python -I tools/skin_preview.py $f --big > logs/preview_$f.txt 2>&1; tail -2 logs/preview_$f.txt; done
