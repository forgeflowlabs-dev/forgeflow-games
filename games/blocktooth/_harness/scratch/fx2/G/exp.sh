#!/bin/bash
# usage: exp.sh <tag>  — case 6 + 6c + boss3 on the live tree, summarized
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
O=_harness/scratch/fx2/G/exp_$1
mkdir -p $O
node _harness/probe_gatekeepers.ts --only 6,6c > $O/p6.txt 2>&1 &
node _harness/probe_boss3.ts > $O/b3.txt 2>&1 &
wait
{
echo "== $1 =="
grep -E "^  (home|Size V) " $O/p6.txt | sed -E 's/ · min windup.*landed by tag/ ·/' | cut -c1-150
grep -E "^  .* × .*: tells .* landed" $O/p6.txt | grep -v "^  home\|^  Size V" | cut -c1-110
grep -E "checks|FAIL|PASS" $O/p6.txt | tail -3
grep -E "tells landed|probe_boss3:" $O/b3.txt
} > $O/sum.txt
cat $O/sum.txt
