# QA lane: 60 s bot play per bout, one la_errs run per bout (port 9335)
: > shots/qa_duel/g_play2.jsonl
for b in g1 v1 c1 p1 t3 g4 m1 j1 t4; do
  node ev.mjs --port=9335 "(__FFG3D__.match && __FFG3D__.__test.endMatch(), __FFG3D__.__test.menu('none'), 1)" >/dev/null 2>&1
  sleep 3
  timeout 200 node la_errs.mjs --port=9335 --bouts=$b --seconds=60 >> shots/qa_duel/g_play2.jsonl 2>&1 || echo "{\"bout\":\"$b\",\"rc\":\"$?\"}" >> shots/qa_duel/g_play2.jsonl
done
echo done >> shots/qa_duel/g_play2.jsonl
