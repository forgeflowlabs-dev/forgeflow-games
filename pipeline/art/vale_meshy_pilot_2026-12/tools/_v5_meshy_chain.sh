#!/bin/bash
# 2026-12-17 v5 Ardit/Lisvel (route A): multi-image body (a-pose) -> remesh 8000 -> rig check -> rig on the remesh; props i23d
set -e
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_pilot_2026-12"
export PYTHONIOENCODING=utf-8
F=concepts/views/final_v5
M="python tools/meshy_v4.py"
rid() { python -c "import json;print([t['task_id'] for t in json.load(open('meshy/v4/_state.json'))['tasks'] if t['char']=='$1' and t['op']=='pilot_v4_remesh' and t.get('status')=='SUCCEEDED'][-1])"; }
body() {   # fid front v2 v3
  $M multi3d $1 $2 $3 $4
  $M remesh $1 8000
  R=$(rid $1); $M rigcheck $1 $R; $M rig $1 task:$R
}
body ardit $F/v5_ardit_front.png $F/v5_ardit_right2.png $F/v5_ardit_back.png
body lisvel $F/v5_lisvel_front.png $F/v5_lisvel_q34.png $F/v5_lisvel_back.png
$M i23d ardit_spear $F/v5_ardit_spear.png
$M i23d ardit_pavise $F/v5_ardit_pavise.png
$M i23d lisvel_bow $F/v5_lisvel_bow.png
$M balance
