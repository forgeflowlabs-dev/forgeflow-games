#!/bin/bash
# variant.sh <tag> <VK spec> [titan]: 3 jobs x 8 seeds (1-24) x 3 biomes = 72 runs, in background
D="/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth/_harness/scratch/cmp/VOLT"; t=${3:-voltkite}
bash "$D/job.sh" ${1}_a "$2" $t 1,2,3,4,5,6,7,8 &
bash "$D/job.sh" ${1}_b "$2" $t 9,10,11,12,13,14,15,16 &
bash "$D/job.sh" ${1}_c "$2" $t 17,18,19,20,21,22,23,24 &
wait
