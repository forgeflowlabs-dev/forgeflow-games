#!/bin/bash
# fighters_D: one fighter's Meshy chain. usage: bash tools/chain.sh <fid> <front> <side> <back> [<prop_name> <prop_img>]
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_D"
export PYTHONIOENCODING=utf-8
F=concepts/views/final
M="python tools/meshy_v4.py"
rid() { python -c "import json;print([t['task_id'] for t in json.load(open('meshy/v4/_state.json'))['tasks'] if t['char']=='$1' and t['op']=='pilot_v4_remesh' and t.get('status')=='SUCCEEDED'][-1])"; }
$M multi3d $1 $F/$2.png $F/$3.png $F/$4.png
$M remesh $1 8000
R=$(rid $1); $M rigcheck $1 $R; $M rig $1 task:$R
if [ -n "$5" ]; then $M i23d $5 $F/$6.png; fi
$M balance
