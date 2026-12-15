# QA lane batch: consecutive-frame captures of several bouts on port 9335
for spec in "t2 5" "g1 0" "c1 5" "g4 0" "t4 5" "m1 0" "p1 3" "t3 0" "j1 0" "v1b 5"; do
  set -- $spec; b=$1; m=$2; bb=${b%b}
  node ev.mjs --port=9335 "(__FFG3D__.match && __FFG3D__.__test.endMatch(), 1)" >/dev/null
  sleep 3
  timeout 400 node duel_strip.mjs --port=9335 --bout=$bb --label=qa_duel/s_$b --seconds=22 --every=2 --width=560 --mode=$m 2>&1 | tail -1
done
