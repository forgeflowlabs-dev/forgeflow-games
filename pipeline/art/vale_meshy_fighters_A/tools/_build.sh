#!/bin/bash
# fighters_A: prop attach -> build -> clip sheets (front + side).  usage: _build.sh <fid> [noprop]
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_A"
export PYTHONIOENCODING=utf-8
B="/c/Program Files/Blender Foundation/Blender 5.1/blender.exe"
if [ "$2" != "noprop" ]; then "$B" -b -P tools/bl_prop_v5.py -- $1 > meshy/_log_prop_$1.txt 2>&1 || { echo prop failed; exit 1; }; fi
"$B" -b -P tools/bl_build.py -- $1 ${1}_v5a > build/_log_$1.txt 2>&1 || { echo build failed; tail -20 build/_log_$1.txt; exit 1; }
U=0,0.2,0.3,0.4,0.55,0.8
for v in 30 100; do
  "$B" -b -P tools/bl_clipsheet.py -- build/$1/$1_raw.glb shots/_cs_$1_y$v attack1:$U attack2:$U cast_a1:$U cast_a2:$U cast_a3:$U cast_ult:$U dash:$U death:0,0.2,0.4,0.6,0.8,1 --yaw=$v > build/_log_cs.txt 2>&1
  python tools/sheet_rows.py shots/_cs_$1_y$v attack1:6 attack2:6 cast_a1:6 cast_a2:6 cast_a3:6 cast_ult:6 dash:6 death:6
done
grep "v3x check\|retime" build/_log_$1.txt | cut -c1-260
python -c "import json;print(json.load(open('build/$1/v3_checks.json'))['_inside_who'])"
