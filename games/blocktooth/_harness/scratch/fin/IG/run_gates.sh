#!/usr/bin/env bash
# usage: run_gates.sh <outdir> [noperf] — fresh vite on 5401; bootcheck molo/whitestacks; (perf prof irongully); shots; kill ONLY the 5401 listener
set -u
GAME="C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
IG="$GAME/_harness/scratch/fin/IG"
OUT="$1"; mkdir -p "$OUT"
cd "$GAME"
BT_FROZEN=1 node node_modules/vite/bin/vite.js --port 5401 --strictPort > "$IG/vite_5401.log" 2>&1 &
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:5401/ && break; sleep 0.5; done
LP=$(netstat -ano | grep LISTENING | grep ":5401 " | awk '{print $5}' | sort -u | head -1)
echo "[$(date +%H:%M)] run_gates: vite 5401 listener pid $LP" >> "$IG/STATUS.txt"
echo "== bootcheck"
timeout 400 python _harness/bootcheck.py --base http://localhost:5401/ --no-serve --headless --titan molo --biome whitestacks --report-dir "$OUT" > "$OUT/bootcheck.txt" 2>&1; echo "bootcheck rc=$?" | tee -a "$OUT/bootcheck.txt"
tail -12 "$OUT/bootcheck.txt"
if [ "${2:-}" != "noperf" ]; then
  echo "== perfcheck prof"
  timeout 600 python _harness/perfcheck.py --base http://localhost:5401/ --no-serve --headless --biome whitestacks --boss irongully --enemies 150 --prof --report-dir "$OUT" > "$OUT/perf_prof.txt" 2>&1; echo "perf rc=$?" | tee -a "$OUT/perf_prof.txt"
  grep -E "BossView|frameprof|FAIL|PASS" "$OUT/perf_prof.txt" | head -20
fi
if [ "${3:-}" != "noshots" ]; then
  echo "== shots"
  timeout 1500 python "$IG/ig_robot_shots.py" --base http://localhost:5401/ --no-serve --headless --out "$OUT/shots" --only "moves,charge,meter,stagger,turn,defeat" > "$OUT/shots.txt" 2>&1; echo "shots rc=$?"
  grep -E "MISSED|Error|error|defeat |draws" "$OUT/shots.txt" | head -30
fi
[ -n "$LP" ] && taskkill //PID $LP //T //F > /dev/null
sleep 1
netstat -ano | grep LISTENING | grep -q ":5401 " && echo "PORT 5401 STILL BUSY" || echo "port 5401 free"
