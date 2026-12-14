#!/bin/bash
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"; G=_harness/scratch/fin/GATE/r2
for k in bal_P-human bal_P-bot bal_Q-human; do until grep -q "$k " $G/summary.txt; do sleep 15; done; done
echo "[$(date +%T)] chrome battery start (bal x3 done)" >> _harness/scratch/fin/GATE/STATUS.txt
bash $G/chrome.sh
echo "[$(date +%T)] chrome battery done" >> _harness/scratch/fin/GATE/STATUS.txt
