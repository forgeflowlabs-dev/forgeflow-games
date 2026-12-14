cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
R=_harness/scratch/tp/RING
cmd //c "start /low /b /wait node _harness/probe_gatekeepers.ts > _harness\scratch\tp\RING\gk2.txt 2>&1"; echo "gk exit $?" >> $R/gates2.done
cmd //c "start /low /b /wait node _harness/probe_boss3.ts > _harness\scratch\tp\RING\boss3_2.txt 2>&1"; echo "boss3 exit $?" >> $R/gates2.done
cmd //c "start /low /b /wait node _harness/probe_ai.ts > _harness\scratch\tp\RING\ai_2.txt 2>&1"; echo "ai exit $?" >> $R/gates2.done
cmd //c "start /low /b /wait node _harness/probe_sim.ts --meta fresh > _harness\scratch\tp\RING\g2_fresh2.log 2>&1"; echo "g2fresh exit $?" >> $R/gates2.done
cmd //c "start /low /b /wait node _harness/probe_sim.ts --meta full > _harness\scratch\tp\RING\g2_full2.log 2>&1"; echo "g2full exit $?" >> $R/gates2.done
echo ALLDONE >> $R/gates2.done
