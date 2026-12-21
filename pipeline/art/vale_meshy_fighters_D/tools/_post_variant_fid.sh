#!/bin/bash
# usage: _post_variant_fid.sh <fid> <variant dir under build/> (2026-12-17 generalised from _post_variant.sh)  (raw already in it)
# bl_orm (AO + roughness zones for THIS mesh's UVs) -> post.py at 2048 and 4096 base colour -> <variant>/dunsom_2k.glb, dunsom_4k.glb
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_D"
F=$1; V=$2
export PYTHONIOENCODING=utf-8
cp build/$V/${F}_raw.glb build/$F/${F}_raw.glb
"/c/Program Files/Blender Foundation/Blender 5.1/blender.exe" -b -P tools/bl_orm.py -- $F > build/$V/_log_orm.txt 2>&1
grep "\[orm\]" build/$V/_log_orm.txt
cp build/$F/${F}_orm.png build/$V/
for S in ${SIZES:-2048}; do
  TEX_SIZE=$S python tools/post.py $F > build/$V/_log_post_$S.txt 2>&1
  tail -3 build/$V/_log_post_$S.txt
  cp build/$F/$F.glb build/$V/${F}_$([ $S = 2048 ] && echo 2k || echo 4k).glb
done
