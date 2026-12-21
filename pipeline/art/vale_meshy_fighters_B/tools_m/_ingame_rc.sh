#!/bin/bash
# 2026-12-17: in-game old vs rc captures in Edge (High), one at a time. usage: _ingame_rc.sh <fid>...
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/pipeline/art/vale_meshy_pilot_2026-12"
export PYTHONIOENCODING=utf-8 CMP_CASTS=1 CMP_WALK=${CMP_WALK:-2}
for f in "$@"; do for w in old rc; do
  python -I tools/compare_shots.py $f $w > build/_log_cmp_${f}_$w.txt 2>&1; echo "$f $w rc=$?"; tail -1 build/_log_cmp_${f}_$w.txt
done; done
