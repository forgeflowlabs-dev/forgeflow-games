#!/bin/bash
# usage: meas.sh <tag> — case 6+6c, boss3, G2 fresh+full on the live tree
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/R/$1
mkdir -p $O
node _harness/probe_gatekeepers.ts --only 6,6c > $O/p6.txt 2>&1 &
node _harness/probe_boss3.ts > $O/b3.txt 2>&1 &
node _harness/probe_sim.ts --det 2 --meta fresh > $O/g2_fresh.txt 2>&1 &
node _harness/probe_sim.ts --det 2 --meta full > $O/g2_full.txt 2>&1 &
wait
{
echo "== $1 $(date +%H:%M) =="
grep -E "^  (home|Size V) " $O/p6.txt | sed -E 's/ · min windup.*landed by tag/ ·/' | cut -c1-150
grep -E "^  .* × .*: tells .* landed" $O/p6.txt | grep -v "^  home\|^  Size V" | cut -c1-110
grep -E "FAIL" $O/p6.txt; grep -E "checks|probe_gatekeepers:" $O/p6.txt | tail -2
grep -E "tells landed|probe_boss3:" $O/b3.txt
for m in fresh full; do echo "G2 $m: $(grep -E '^clears' $O/g2_$m.txt) :: $(grep -E '^GATE 2' $O/g2_$m.txt)"; grep -E "^  X" $O/g2_$m.txt; done
} > $O/sum.txt
cat $O/sum.txt
