#!/bin/bash
# fighters_A: multi-image body (a-pose) -> remesh 8000 -> rig check -> rig on the remesh; prop i23d.  usage: _chain.sh <fid> <prop_name>
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_A"
export PYTHONIOENCODING=utf-8
F=concepts/views/final; M="python tools/meshy_v4.py"; P=${1:0:1}
rid() { python -c "import json;print([t['task_id'] for t in json.load(open('meshy/v4/_state.json'))['tasks'] if t['char']=='$1' and t['op']=='pilot_v4_remesh' and t.get('status')=='SUCCEEDED'][-1])"; }
$M multi3d $1 $F/${P}_front.png $F/${P}_right.png $F/${P}_back.png
$M remesh $1 8000
R=$(rid $1); $M rigcheck $1 $R; $M rig $1 task:$R
"/c/Program Files/Blender Foundation/Blender 5.1/blender.exe" -b -P tools/bl_rig_fix.py -- $1 > meshy/_log_rigfix_$1.txt 2>&1; grep "\[rigfix\]" meshy/_log_rigfix_$1.txt
$M i23d $2 $F/$3.png
$M balance
