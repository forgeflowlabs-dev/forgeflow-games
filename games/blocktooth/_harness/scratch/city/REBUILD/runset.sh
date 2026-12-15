#!/bin/bash
# usage: runset.sh <tree> <outdir> [meta] [jobsfile]  -- jobs x 3 biomes, 6 parallel
H="/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth/_harness/scratch/city/REBUILD"
T="$H/trees/$1"; D="$H/$2"; M=${3:-fresh}; J=${4:-$H/jobs.txt}; mkdir -p "$D"
export T D M
cat "$J" | xargs -P 6 -L 1 bash -c 'node "$T/_harness/dep.ts" --titan $0 --seed $1 --meta $M --json "$D/$0_$1.json" > "$D/$0_$1.log" 2>&1'
echo DONE $D
