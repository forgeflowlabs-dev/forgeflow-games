#!/bin/bash
# usage: phuman.sh <tree>  -- P-human policy seeds 1-24, 4 titans in parallel
cd "trees/$1"
for t in molo voltkite hearthback briarwick; do
  node _harness/probe_balance.ts --sets P-human --titans $t --seeds 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24 --json ../../ph_$1_$t.json > ../../ph_$1_$t.log 2>&1 &
done
wait
echo DONE $1
