Set-Location "C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth"
$lr = "C:\Users\TestRun\AppData\Local\Temp\claude\C--Users-TestRun-Claude-Claw\90494ede-f2e5-4eca-90f6-c7876a4b3b71\scratchpad\lowrun.ps1"
foreach ($p in @('probe_evolutions','probe_ult','probe_icons','probe_upgrades','probe_meta')) {
  $r = & $lr -Script "_harness/$p.ts" -Log "_harness/scratch/tp/DATA/g_$p.log"
  "$p $r" | Out-File -Append -Encoding utf8 "_harness/scratch/tp/DATA/gates_summary.txt"
}
"DONE" | Out-File -Append -Encoding utf8 "_harness/scratch/tp/DATA/gates_summary.txt"
