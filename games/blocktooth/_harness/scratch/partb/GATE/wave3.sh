#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/partb/GATE/o3
mkdir -p $O
run(){ n=$1; shift; "$@" > $O/$n.txt 2>&1; echo "RC=$?" >> $O/$n.txt; }
run net4_1337 node _harness/net/probe_net4.ts --seed 1337 --tag g3_1337 &
run net4_7 node _harness/net/probe_net4.ts --seed 7 --tag g3_7 &
run net4_solo node _harness/net/probe_net4.ts --world solo --tag g3_solo &
run room4 node _harness/net/probe_room4.ts &
run lobby node _harness/net/probe_lobby.ts &
run edges node _harness/net/probe_edges.ts &
run vshash node _harness/net/probe_vshash.ts &
wait
echo done > $O/wave3.done
