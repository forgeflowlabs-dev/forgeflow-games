#!/bin/bash
# fighters_C: multi-image body (a-pose, 4K) -> remesh 8000 -> rig check -> rig on the remesh; then the props (i23d)
# usage: chain_body.sh <fid> <front> <v2> <v3> -- <prop_name> <prop_img> [<prop_name> <prop_img>]
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_fighters_C"
export PYTHONIOENCODING=utf-8
M="python tools/meshy_v4.py"
fid=$1; shift; imgs=(); while [ "$1" != "--" ] && [ -n "$1" ]; do imgs+=("$1"); shift; done; shift || true
$M multi3d $fid "${imgs[@]}"
$M remesh $fid 8000
R=$(python -c "import json;print([t['task_id'] for t in json.load(open('meshy/v4/_state.json'))['tasks'] if t['char']=='$fid' and t['op']=='pilot_v4_remesh' and t.get('status')=='SUCCEEDED'][-1])")
$M rigcheck $fid $R
$M rig $fid task:$R
while [ -n "$1" ]; do $M i23d $1 $2; shift 2; done
$M balance
