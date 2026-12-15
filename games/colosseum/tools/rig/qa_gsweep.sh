# QA lane: G checks - every bout starts, then 60 s bot play on 9 bouts (port 9335)
node la_errs.mjs --port=9335 --bouts=t1,t2,t3,t4,g1,g2,g3,g4,g5,j1,v1,v2,v3,v4,v5,j2,p1,p2,p3,p4,j3,m1,c1,c2,c3,k1,k2,k3,c4,l1,l2,l3,pit --seconds=2 > shots/qa_duel/g_start.jsonl 2>&1
node la_errs.mjs --port=9335 --bouts=t2,g1,v1,c1,p1,t3,g4,m1,j1 --seconds=60 > shots/qa_duel/g_play.jsonl 2>&1
echo done >> shots/qa_duel/g_play.jsonl
