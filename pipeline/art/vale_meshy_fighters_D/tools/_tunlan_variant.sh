#!/bin/bash
# 2026-12-18: tunlan build variant. usage: _tunlan_variant.sh <variant dir> (env passes through to bl_build)
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_D"
export PYTHONIOENCODING=utf-8
V=$1; mkdir -p build/$V
"/c/Program Files/Blender Foundation/Blender 5.1/blender.exe" -b -P tools/bl_build.py -- tunlan tunlan_v5a > build/$V/_log_build.txt 2>&1
cp build/tunlan/tunlan_raw.glb build/tunlan/v3_checks.json build/$V/
bash tools/_post_variant_fid.sh tunlan $V > build/$V/_log_postall.txt 2>&1
cp build/$V/v3_checks.json build/tunlan/
python -I tools/_stride_dbg2.py build/$V/tunlan_2k.glb > build/$V/_stride_dbg.txt 2>&1
python -I tools/timing_v3x.py tunlan > build/$V/_timing.txt 2>&1
grep -E "check " build/$V/_log_build.txt | sed -E "s/'body_lowest.*//" | cut -c1-140
head -1 build/$V/_stride_dbg.txt; cat build/$V/_timing.txt | sed -E "s/'one_frame.*//"
