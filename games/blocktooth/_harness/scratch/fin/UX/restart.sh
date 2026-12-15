#!/bin/sh
# UX lane: restart OUR vite on :5402 only (kills processes whose command line has "--port 5402")
cd "C:/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { \$_.Name -eq 'node.exe' -and \$_.CommandLine -like '*vite*' -and \$_.CommandLine -like '*--port 5402 --strictPort*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force; 'killed ' + \$_.ProcessId }"
[ "$1" = "stop" ] && exit 0
(BT_FROZEN=1 npx vite --port 5402 --strictPort > _harness/scratch/fin/UX/vite5402.log 2>&1 &)
sleep 7
netstat -ano | grep ":5402 " | grep LISTEN
