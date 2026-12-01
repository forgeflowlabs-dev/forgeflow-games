#!/bin/sh
# sh la_batch.sh <prefix> <bout> [<bout> ...]   (lane A: photograph bouts on port 9333 + dump the cast/kit state)
P=$1; shift
for b in "$@"; do
  node ev.mjs --port=9333 "__FFG3D__.__test.menu('none')" >/dev/null
  node watch.mjs --port=9333 --label=${P}_$b --bout=$b --n=${N:-8} --interval=${IV:-900} --when=fight > /dev/null 2>&1
  python sheet.py ${P}_$b crop 4 >/dev/null
  node ev.mjs --port=9333 "JSON.stringify({bout:'$b', errs: __FFG3D__.cast.errors, miss: __FFG3D__.cast.kitMissing, fb: __FFG3D__.cast.fallbacks, actors: __FFG3D__.cast.actors().map(a=>({id:a.id, cls:a.cls, w:a.kit.weaponPiece, s:a.kit.shieldPiece, bl:a.kit.blazon, off:a.kit.offhand, net:a.kit.net, arm:a.kit.arm, belt:a.kit.belt, board:a.kit.board, gap:a.kit.shaftGap, low:(a.lowAim||[]).slice(-3)}))})"
done
