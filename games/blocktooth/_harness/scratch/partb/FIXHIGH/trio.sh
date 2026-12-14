#!/bin/bash
# usage: trio.sh NAME 'JSON-overrides'  -> NAME_bots, NAME_hsolo, NAME_hidle (36 matches each) on the LIVE tree, in parallel
D="C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth/_harness/scratch/partb/FIXHIGH"
N=$1; J=$2
"$D/hm.sh" ${N}_bots "$J" --wide --jobs 3 &
"$D/hm.sh" ${N}_hsolo "$J" --wide --jobs 3 --human 0 --human-driver solo &
"$D/hm.sh" ${N}_hidle "$J" --wide --jobs 3 --human 0 --human-driver idle &
wait
