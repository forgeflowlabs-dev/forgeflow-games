#!/bin/bash
# usage: c4sweep.sh <label> ; env C4X/C4E set by caller
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
for t in briarwick hearthback molo voltkite; do
  WALK_ONLY=4/lockwater/$t node _harness/probe_gatekeepers.ts --only 6c 2>&1 | grep "caisson4\] × $t: tells"
done
