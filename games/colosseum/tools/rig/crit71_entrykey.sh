#!/bin/sh
# v71 critic: does a key pressed during the bout's entry act at FIGHT start? sh crit71_entrykey.sh <Code> <delay_s> "<click1>" ...
cd "$(dirname "$0")"; KEY=$1; DL=$2; shift 2
for c in "$@"; do node own_drive.mjs --port=9334 click "$c" 1000 >/dev/null; done
node own_drive.mjs --port=9334 eval "(()=>{const m=__FFG3D__.match; const C=m.combat; window.__SK__=[]; const em=C.emit.bind(C); C.emit=(t,d)=>{__SK__.push([+C.time.toFixed(2),m.state,t,d&&(d.id||d.attacker)]); return em(t,d)}; window.__SKS__=[]; const iv=setInterval(()=>{__SKS__.push([m.state,+m.stateT.toFixed(2),+(m.player.stamina).toFixed(0), m.player.phase]); if(__SKS__.length>150)clearInterval(iv)},100); return m.state})()"
sleep $DL; node own_drive.mjs --port=9334 key $KEY 80 >/dev/null; [ -n "$KEY2" ] && sleep 0.3 && node own_drive.mjs --port=9334 key $KEY2 80 >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do sleep 1; s=$(node own_drive.mjs --port=9334 eval "__FFG3D__.match.state"); [ "$s" = '"fight"' ] && break; done; sleep 3
node own_drive.mjs --port=9334 eval "({ev:__SK__.filter(e=>e[3]==='player').slice(0,6), keyAt: null, firstFight:__SKS__.find(x=>x[0]==='fight'), dodgeRows:__SKS__.filter(x=>x[0]==='fight'&&x[3]!=='idle').slice(0,3), entryRows:__SKS__.filter((x,i)=>i%10==0).slice(0,8)})"
