U=http://localhost:8788/games/colosseum/index.html
L=shots/ship_screen
node ship_keepvis.mjs --port=9334 --seconds=4000 > $L/keepvis.log 2>&1 &
timeout 200 node boot.mjs --url=$U --label=ship_boot4 --port=9334 > $L/boot4.log 2>&1
timeout 1800 node ship_strip.mjs --port=9334 --bout=v1 --label=v1_c --seconds=36 --every=2 --pre=ship_director.js --modes=parry,backoff,kickwait --modelen=8 > $L/v1_c.log 2>&1
timeout 1500 node ship_strip.mjs --port=9334 --bout=g4 --label=g4_b --seconds=26 --every=3 --pre=ship_director.js --modes=walkin,wait --modelen=8 > $L/g4_b.log 2>&1
timeout 1500 node ship_strip.mjs --port=9334 --bout=t4 --label=t4_b --seconds=22 --every=3 --pre=ship_director.js --modes=walkin,wait,turtle --modelen=7 > $L/t4_b.log 2>&1
echo DONE > $L/batch1b.done
