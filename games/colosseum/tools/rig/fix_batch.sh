# duel fix lane: the proof runs (real play, player's camera, consecutive frames) on 9334
cap() { b=$1; l=$2; s=$3; shift 3
  node ev.mjs --port=9334 "location.reload(), 1" >/dev/null
  for i in $(seq 1 60); do sleep 1; r=$(node ev.mjs --port=9334 "!!(window.__FFG3D__&&__FFG3D__.__test&&__FFG3D__.cast)" 2>/dev/null); [ "$r" = "true" ] && break; done
  sleep 2
  echo "$l: $(timeout 900 node duel_strip.mjs --port=9334 --bout=$b --label=duel_onscreen/$l --seconds=$s --every=2 --width=560 "$@" 2>&1 | tail -1)"
}
cap v1 run_v1 45
cap g1 run_g1 40
cap t4 run_t4 40
cap c1 run_c1 40
cap c3 run_c3 35
cap p1 run_p1 30
cap g5 run_g5 35
cap t2 run_t2_staged 40 --modes=breakopen,spent,clock,step,kick --modelen=7
cap m1 run_m1 25
cap g4 run_g4 30
echo BATCH_DONE
