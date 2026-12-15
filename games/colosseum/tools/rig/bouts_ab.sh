#!/bin/sh
# usage: sh bouts_ab.sh <label> <bout> <modes...>   e.g. sh bouts_ab.sh p7 c3 new old new old
# Same page session, bouts alternated by cast mode; GPU load sampled during each.
L=$1; B=$2; shift 2; i=0
for M in "$@"; do
  i=$((i+1))
  node ev.mjs "(()=>{const G=__FFG3D__;if(G.match)G.__test.endMatch();G.cast.mode='$M';G.res.pinned=false;G.__test.menu('none');return G.cast.mode})()" >/dev/null
  sleep 3
  (pwsh -File gpu_sample.ps1 -Samples 6 -Interval 3 -Tag "${L}_${B}_${M}_$i" > runs/${L}_${B}_${M}_${i}_gpu.txt 2>&1 &)
  node play.mjs --label=${L}_${B}_${M}_$i --bout=$B --seconds=${SECS:-70} > runs/${L}_${B}_${M}_${i}_play.txt 2>&1
  node fightrep.mjs runs/${L}_${B}_${M}_${i}_play.json
  grep -E "Intel|NVIDIA" runs/${L}_${B}_${M}_${i}_gpu.txt | tr -s ' ' | sed 's/^/    gpu: /'
done
