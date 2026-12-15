#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/partb/GATE/o2
run(){ n=$1; shift; "$@" > $O/$n.txt 2>&1; echo "RC=$?" >> $O/$n.txt; }
run vs_full node _harness/vs/probe_vs.ts --jobs 6 --solo-full --json $O/vs_full.json &
run net4_1337 node _harness/net/probe_net4.ts --seed 1337 --tag gate1337 &
run net4_7 node _harness/net/probe_net4.ts --seed 7 --tag gate7 &
run room4 node _harness/net/probe_room4.ts &
wait
echo W2DONE > $O/wave2.done
