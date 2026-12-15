#!/bin/bash
# Gate battery node sims, strictly sequential at low priority. Each log ends with "exit N" (wrapper), judge by probe tail.
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
G=_harness/scratch/fin/GATE; WG='_harness\scratch\fin\GATE'
R='_harness\scratch\tp\MERGE\runp.cmd'
st() { echo "[$(date +%T)] $*" >> $G/STATUS.txt; }
for m in fresh full; do
  st "GATE2 $m start"
  cmd //c "start /low /b /wait cmd /c $R _harness/probe_sim.ts $WG\g2_$m.log --det 2 --meta $m"
  st "GATE2 $m done :: $(tail -n 3 $G/g2_$m.log | tr '\n' ' ' | cut -c1-300)"
done
mkdir -p $G/probes
for p in ai city combat econ titan upgrades ult evolutions boss3 map meta endless icons gatekeepers; do
  s=$(date +%s)
  cmd //c "start /low /b /wait cmd /c $R _harness/probe_$p.ts $WG\probes\probe_$p.log"
  e=$(date +%s)
  echo "$p $((e-s))s :: $(tail -n 3 $G/probes/probe_$p.log | tr '\n' ' ' | cut -c1-300)" >> $G/probes/summary.txt
done
st "probes done"
for s in P-human P-bot Q-human; do
  cmd //c "start /low /b /wait cmd /c $R _harness/probe_balance.ts $WG\bal_$s.log --sets $s --json $WG\bal_$s.json"
  st "balance $s done :: $(tail -n 2 $G/bal_$s.log | tr '\n' ' ' | cut -c1-200)"
done
st "SIMS DONE"
