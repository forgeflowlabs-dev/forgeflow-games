U=http://localhost:8788/games/colosseum/index.html
echo "== start all 33"; timeout 1500 node duel_sweep.mjs --port=9334 --url=$U --bouts=all --play=0 --label=fix_gstart 2>&1 | tail -36
echo "== bot play 60 s"; timeout 1500 node duel_sweep.mjs --port=9334 --url=$U --bouts=t2,g1,v1,c1,c3,p1,t3,g4,m1,j1,t1,v2 --play=60 --label=fix_gplay 2>&1 | tail -14
echo "== cast=old"; timeout 600 node duel_sweep.mjs --port=9334 --url="$U?cast=old" --bouts=t2,v1 --play=25 --label=fix_gold 2>&1 | tail -4
echo G_DONE
