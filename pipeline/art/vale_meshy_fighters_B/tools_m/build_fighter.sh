#!/bin/bash
# usage: build_fighter.sh <fid> [tag]   rig fix -> prop -> build -> orm -> post (2k + 4k); logs in build/<fid>/
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_B"
export PYTHONIOENCODING=utf-8
BL="/c/Program Files/Blender Foundation/Blender 5.1/blender.exe"
F=$1; T=${2:-b1}; mkdir -p build/$F
[ "$SKIP_PREP" = 1 ] || {
"$BL" -b -P tools_m/bl_rig_fix.py -- $F > build/$F/_log_rigfix.txt 2>&1; grep "\[rigfix\]" build/$F/_log_rigfix.txt | cut -c1-300
"$BL" -b -P tools_m/bl_prop_v5.py -- $F > build/$F/_log_prop.txt 2>&1; grep "\[propv5\]" build/$F/_log_prop.txt | cut -c1-400
}
"$BL" -b -P tools_m/bl_build.py -- $F ${F}_v5a > build/$F/_log_build_$T.txt 2>&1; grep "\[build\]" build/$F/_log_build_$T.txt | grep -v " clip " | cut -c1-330 | tail -60
"$BL" -b -P tools_m/bl_orm.py -- $F > build/$F/_log_orm.txt 2>&1; grep "\[orm\]" build/$F/_log_orm.txt | tail -3
for S in 2048 4096; do
  TEX_SIZE=$S python tools_m/post.py $F > build/$F/_log_post_$S.txt 2>&1; tail -2 build/$F/_log_post_$S.txt
  cp build/$F/$F.glb build/$F/${F}_$([ $S = 2048 ] && echo 2k || echo 4k).glb
done
