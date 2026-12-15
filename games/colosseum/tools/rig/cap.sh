# sh cap.sh <bout> <label> <seconds> <modes|-> [extra args]   (fix lane: reload + strip capture on 9334)
b=$1; l=$2; s=$3; m=$4; shift 4
node ev.mjs --port=9334 "location.reload(), 1" >/dev/null
for i in $(seq 1 60); do sleep 1; r=$(node ev.mjs --port=9334 "!!(window.__FFG3D__&&__FFG3D__.__test&&__FFG3D__.cast)" 2>/dev/null); [ "$r" = "true" ] && break; done
sleep 2
if [ "$m" = "-" ]; then timeout 600 node duel_strip.mjs --port=9334 --bout=$b --label=$l --seconds=$s --every=2 --width=560 "$@" 2>&1 | tail -1
else timeout 600 node duel_strip.mjs --port=9334 --bout=$b --label=$l --seconds=$s --every=2 --width=560 --modes=$m --modelen=60 "$@" 2>&1 | tail -1; fi
