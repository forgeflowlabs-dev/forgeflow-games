#!/bin/sh
# Alternate: 15 s no extra CPU load / 15 s with N burner threads, R rounds; the game page's
# per-second frame median / GPU timer / GPU index printed for each phase.
N=${1:-12}; R=${2:-3}
for r in $(seq 1 $R); do
  echo "round $r OFF: $(node ev.mjs "__GI__.timeline(12).then(a=>a.map(x=>x.join('/')).join(' '))")"
  (node cpuload.mjs --threads=$N --seconds=14 &)
  sleep 1
  echo "round $r ON:  $(node ev.mjs "__GI__.timeline(12).then(a=>a.map(x=>x.join('/')).join(' '))")"
  sleep 2
done
