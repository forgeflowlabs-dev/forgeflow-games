# ship-screen lane: checks batch 2 (rig Chrome on 9334). Run after batch 1.
U=http://localhost:8788/games/colosseum/index.html
L=shots/ship_screen
mkdir -p $L/checks
timeout 600 node boot.mjs --url=$U --label=ship_boot3 --port=9334 --clear > $L/checks/boot_cold.log 2>&1
node ship_keepvis.mjs --port=9334 --seconds=9000 > $L/keepvis2.log 2>&1 &
timeout 1500 node ship_strip.mjs --port=9334 --bout=v1 --label=v1_abort --seconds=24 --every=2 --pre=ship_director.js --modes=backoff,parry --modelen=12 > $L/v1_abort.log 2>&1
timeout 600 node ship_clash_check.mjs --port=9334 > $L/checks/clash.log 2>&1
timeout 1200 node ship_strip.mjs --port=9334 --bout=m1 --label=m1_turtle --seconds=16 --every=3 --modes=turtle --modelen=30 > $L/m1_turtle.log 2>&1
node ev.mjs --port=9334 "(() => { const I = __FFG3D__.inventory; window.__INV_BAK__ = JSON.stringify(I.toJSON()); if (!I.owned.weapon.includes('hasta')) I.owned.weapon.push('hasta'); if (!I.owned.shield.includes('parmula')) I.owned.shield.push('parmula'); I.equipped.weapon = 'hasta'; I.equipped.shield = 'parmula'; return I.equipped; })()" > $L/checks/spear_equip.log 2>&1
timeout 1200 node ship_strip.mjs --port=9334 --bout=t2 --label=spear_heavy --seconds=14 --every=2 --modes=heavy --modelen=30 > $L/spear_heavy.log 2>&1
node ev.mjs --port=9334 "(() => { const I = __FFG3D__.inventory; I.load(JSON.parse(window.__INV_BAK__)); I.save(); return I.equipped; })()" >> $L/checks/spear_equip.log 2>&1
timeout 900 node ship_ui.mjs --port=9334 > $L/checks/ui_desk.log 2>&1
timeout 900 node ship_ui.mjs --port=9334 --phone > $L/checks/ui_phone.log 2>&1
timeout 900 node ship_phone.mjs --port=9334 --bout=v1 --seconds=22 > $L/checks/phone.log 2>&1
timeout 1500 node duel_sweep.mjs --port=9334 --url=$U --bouts=all --play=0 --label=ship_start33 > $L/checks/start33.log 2>&1
timeout 2400 node duel_sweep.mjs --port=9334 --url=$U --bouts=t2,g1,v1,p4,c1,l1,c3,g2,g4,m1,j1,t1 --play=60 --label=ship_play60 > $L/checks/play60.log 2>&1
timeout 900 node qa_gcheck.mjs --port=9334 > $L/checks/gcheck.log 2>&1
timeout 900 node cam_side.mjs --port=9334 --bout=v1 --seconds=40 > $L/checks/cam_v1.log 2>&1
timeout 900 node cam_side.mjs --port=9334 --bout=g1 --seconds=40 > $L/checks/cam_g1.log 2>&1
timeout 1500 node ui_tour.mjs --port=9334 --w=1536 --h=798 --label=ship_desk --only=title,settings,hub,armoury,smith,training,results,duel > $L/checks/tour_desk.log 2>&1
timeout 1500 node ui_tour.mjs --port=9334 --w=844 --h=390 --phone --label=ship_phone --only=title,settings,hub,armoury,smith,training,results,duel > $L/checks/tour_phone.log 2>&1
node ev.mjs --port=9334 "(__FFG3D__.__test.menu('none'), __FFG3D__.__test.startMatch('t1'), 1)" > $L/checks/tut_start.log 2>&1
for i in $(seq 1 120); do st=$(node ev.mjs --port=9334 "__FFG3D__.match ? __FFG3D__.match.state : 'none'"); case "$st" in *fight*) break;; esac; sleep 1; done
node ev.mjs --port=9334 @ship_tut_stub.js >> $L/checks/tut_start.log 2>&1
timeout 600 node ship_tut.mjs --port=9334 --seconds=130 > $L/checks/tut.log 2>&1
node ev.mjs --port=9334 "({ calls: window.__TL__, hints: window.__TL_HINTS__ })" > $L/checks/tut_lessons.json 2>&1
echo BATCH2_DONE > $L/batch2.done
