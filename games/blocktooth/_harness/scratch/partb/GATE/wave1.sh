#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/partb/GATE/o2
mkdir -p $O
run(){ n=$1; shift; "$@" > $O/$n.txt 2>&1; echo "RC=$?" >> $O/$n.txt; }
run tsc node_modules/.bin/tsc --noEmit -p _harness/scratch/partb/GATE/tsconfig.json &
run detban node _harness/detban.ts &
run core node _harness/probe_core.ts &
run vsworld node _harness/probe_vsworld.ts &
run vsrules node _harness/probe_vsrules.ts &
run titanvs node _harness/probe_titanvs.ts &
run vshash node _harness/net/probe_vshash.ts &
run lobby node _harness/net/probe_lobby.ts &
run edges node _harness/net/probe_edges.ts &
run vsreport node _harness/portal/probe_vsreport.ts &
wait
