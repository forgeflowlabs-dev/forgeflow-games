#!/bin/bash
# 2026-12-18: rishal build variant. usage: _rishal_variant.sh <variant dir> (env passes through to bl_build)
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_D"
export PYTHONIOENCODING=utf-8 RUN_TARGET=${RUN_TARGET:-3.26} PIN_BAND=${PIN_BAND:-0.14}
V=$1; mkdir -p build/$V
"/c/Program Files/Blender Foundation/Blender 5.1/blender.exe" -b -P tools/bl_build.py -- rishal rishal_v5a > build/$V/_log_build.txt 2>&1
echo "build rc=$?"
cp build/rishal/rishal_raw.glb build/rishal/v3_checks.json build/$V/
bash tools/_post_variant_fid.sh rishal $V > build/$V/_log_postall.txt 2>&1
cp build/$V/v3_checks.json build/rishal/
python -I tools/_stride_rishal.py build/$V/rishal_2k.glb > build/$V/_stride.txt 2>&1
python -I tools/timing_v3x.py rishal > build/$V/_timing.txt 2>&1
grep -E "check " build/$V/_log_build.txt | sed -E "s/'body_lowest.*//" | cut -c1-150
cat build/$V/_stride.txt | head -12; cat build/$V/_timing.txt | sed -E "s/'one_frame.*//"
