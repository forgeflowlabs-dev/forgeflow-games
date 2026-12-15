#!/bin/bash
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
L=_harness/scratch/bosshp/SHIP/logs
B=http://localhost:5178/
run() { n=$1; shift; echo "[$(date +%H:%M:%S)] START $n" >> $L/browser_seq.status; "$@" > $L/$n.log 2>&1; echo "[$(date +%H:%M:%S)] END $n exit $?" >> $L/browser_seq.status; }
run bootcheck python _harness/bootcheck.py --base $B --no-serve --headless
run bootcheck_vs python _harness/vs/bootcheck_vs.py --base $B --no-serve --headless
run lobbysmoke python _harness/scratch/partb/SHIP/lobbysmoke.py --base $B --no-serve --headless
run nobot_text python _harness/vs/nobot_text.py --base $B --no-serve --headless --two-windows
run playtest_vs python _harness/vs/playtest_vs.py --base $B --no-serve --headless
run portalcheck python _harness/portal/portalcheck.py --headless
run online4_h4 python _harness/net/online4.py
