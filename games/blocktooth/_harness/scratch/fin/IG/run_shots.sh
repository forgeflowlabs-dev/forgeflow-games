#!/usr/bin/env bash
# usage: run_shots.sh <outdir> [only] — fresh vite on 5401 (BT_FROZEN caches modules), shots, kill ONLY the 5401 listener tree
set -u
GAME="C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
IG="$GAME/_harness/scratch/fin/IG"
cd "$GAME"
BT_FROZEN=1 node node_modules/vite/bin/vite.js --port 5401 --strictPort > "$IG/vite_5401.log" 2>&1 &
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:5401/ && break; sleep 0.5; done
LP=$(netstat -ano | grep LISTENING | grep ":5401 " | awk '{print $5}' | sort -u | head -1)
echo "vite 5401 listener pid $LP" | tee -a "$IG/STATUS.txt"
timeout 1500 python "$IG/ig_robot_shots.py" --base http://localhost:5401/ --no-serve --headless --out "$1" --only "${2:-moves,charge,meter,stagger,turn,defeat}" > "$1.txt" 2>&1; echo "shots rc=$?"
grep -E "MISSED|Error|error|defeat " "$1.txt" | head -30
[ -n "$LP" ] && taskkill //PID $LP //T //F > /dev/null
sleep 1
netstat -ano | grep LISTENING | grep -q ":5401 " && echo "PORT 5401 STILL BUSY" || echo "port 5401 free"
