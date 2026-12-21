#!/bin/bash
# usage: _post_variant.sh <variant dir under build/, e.g. _dunsom_v4a>  (raw already in it)
# bl_orm (AO + roughness zones for THIS mesh's UVs) -> post.py at 2048 and 4096 base colour -> <variant>/dunsom_2k.glb, dunsom_4k.glb
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_pilot_2026-12"
V=$1
export PYTHONIOENCODING=utf-8
cp build/$V/dunsom_raw.glb build/dunsom/dunsom_raw.glb
"/c/Program Files/Blender Foundation/Blender 5.1/blender.exe" -b -P tools/bl_orm.py -- dunsom > build/$V/_log_orm.txt 2>&1
grep "\[orm\]" build/$V/_log_orm.txt
cp build/dunsom/dunsom_orm.png build/$V/
for S in 2048 4096; do
  TEX_SIZE=$S python tools/post.py dunsom > build/$V/_log_post_$S.txt 2>&1
  tail -3 build/$V/_log_post_$S.txt
  cp build/dunsom/dunsom.glb build/$V/dunsom_$([ $S = 2048 ] && echo 2k || echo 4k).glb
done
