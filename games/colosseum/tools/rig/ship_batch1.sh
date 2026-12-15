# ship-screen lane: capture batch 1 (rig Chrome on 9334)
U=http://localhost:8788/games/colosseum/index.html
L=shots/ship_screen
timeout 200 node boot.mjs --url=$U --label=ship_boot2 --port=9334 > $L/boot2.log 2>&1
timeout 1500 node ship_strip.mjs --port=9334 --bout=m1 --label=m1_a --seconds=36 --every=3 --pre=ship_director.js --modes=stepback,stepside,wait,kickwait --modelen=6 > $L/m1_a.log 2>&1
timeout 1500 node ship_strip.mjs --port=9334 --bout=g4 --label=g4_a --seconds=32 --every=3 --pre=ship_director.js --modes=walkin,wait,parry,backoff --modelen=8 > $L/g4_a.log 2>&1
timeout 1500 node ship_strip.mjs --port=9334 --bout=t4 --label=t4_a --seconds=30 --every=3 --pre=ship_director.js --modes=walkin,wait,kickwait,parry --modelen=7.5 > $L/t4_a.log 2>&1
timeout 1800 node ship_strip.mjs --port=9334 --bout=v1 --label=v1_b --seconds=32 --every=2 --pre=ship_director.js --modes=parry,backoff,kickwait,parry --modelen=8 > $L/v1_b.log 2>&1
echo BATCH1_DONE > $L/batch1.done
