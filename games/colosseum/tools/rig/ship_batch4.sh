U=http://localhost:8788/games/colosseum/index.html
L=shots/ship_screen
node ship_keepvis.mjs --port=9334 --seconds=3000 > $L/keepvis4.log 2>&1 &
timeout 300 node boot.mjs --url=$U --label=ship_boot6 --port=9334 > $L/checks/boot6.log 2>&1
sleep 8
timeout 1200 node ship_strip.mjs --port=9334 --bout=t4 --label=t4_d --seconds=16 --every=3 --pre=ship_director.js --modes=walkin,wait --modelen=8 > $L/t4_d.log 2>&1
node ev.mjs --port=9334 "(() => { const I = __FFG3D__.inventory; window.__INV_BAK__ = JSON.stringify(I.toJSON()); if (!I.owned.weapon.includes('hasta')) I.owned.weapon.push('hasta'); if (!I.owned.shield.includes('parmula')) I.owned.shield.push('parmula'); I.equipped.weapon = 'hasta'; I.equipped.shield = 'parmula'; return I.equipped; })()" > $L/checks/spear_equip3.log 2>&1
timeout 1200 node ship_strip.mjs --port=9334 --bout=t2 --label=spear_heavy3 --seconds=12 --every=2 --modes=heavy --modelen=30 > $L/spear_heavy3.log 2>&1
node ev.mjs --port=9334 "(() => { const I = __FFG3D__.inventory; I.load(JSON.parse(window.__INV_BAK__)); I.save(); return I.equipped; })()" >> $L/checks/spear_equip3.log 2>&1
timeout 900 node ship_ui.mjs --port=9334 --phone > $L/checks/ui_phone3.log 2>&1
echo DONE > $L/batch4.done
