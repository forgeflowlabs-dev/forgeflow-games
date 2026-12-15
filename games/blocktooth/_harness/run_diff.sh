#!/bin/sh
# usage: run_diff.sh <difficulty> <outdir> <seeds> [titanset: a|b]   (runs the human-like policy; 2 procs per difficulty)
d=$1; out=$2; seeds=$3
mkdir -p "$out"
node _harness/probe_balance.ts --sets P-human --difficulty $d --titans molo,voltkite --seeds $seeds --json "$out/${d}_a.json" > "$out/${d}_a.log" 2>&1 &
node _harness/probe_balance.ts --sets P-human --difficulty $d --titans hearthback,briarwick --seeds $seeds --json "$out/${d}_b.json" > "$out/${d}_b.log" 2>&1 &
