#!/bin/bash
# usage: chain.sh <fid> <front> <side> <back> <prop name> <prop png>   (body multi3d -> remesh 8000 -> rigcheck -> rig; prop i23d)
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_B"
export PYTHONIOENCODING=utf-8
M="python -I tools_m/meshy_v4.py"
rid() { python -c "import json;print([t['task_id'] for t in json.load(open('meshy/_state.json'))['tasks'] if t['char']=='$1' and t['op']=='pilot_v4_remesh' and t.get('status')=='SUCCEEDED'][-1])"; }
$M multi3d $1 $2 $3 $4
$M remesh $1 8000
R=$(rid $1); $M rigcheck $1 $R; $M rig $1 task:$R
$M i23d $5 $6
$M balance
