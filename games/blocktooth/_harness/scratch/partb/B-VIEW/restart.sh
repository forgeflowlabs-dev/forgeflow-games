#!/bin/bash
# restart vite (:5397) + the daemon with fresh modules; then menus -> VS match
cd "$(dirname "$0")"
pid=$(powershell -NoProfile -Command "(Get-CimInstance Win32_Process | Where-Object { \$_.CommandLine -like '*vsd.py*' -and \$_.Name -eq 'python.exe' }).ProcessId"); [ -n "$pid" ] && taskkill //PID $pid //T //F > /dev/null 2>&1
vp=$(netstat -ano | grep "LISTENING" | grep ":5397" | awk '{print $5}' | head -1); [ -n "$vp" ] && taskkill //PID $vp //T //F > /dev/null 2>&1
sleep 1
(cd ../../../.. && BT_FROZEN=1 nohup npx vite --port 5397 --strictPort > _harness/scratch/partb/B-VIEW/vite5397.log 2>&1 &)
for i in $(seq 1 30); do if curl -s -m 3 -o /dev/null -w "%{http_code}" http://localhost:5397/ | grep -q 200; then break; fi; sleep 2; done
: > cmds.txt
W=${W:-960}; H=${H:-540}
(nohup python -u vsd.py --base http://localhost:5397/ --headless --angle vulkan --width $W --height $H > vsd.log 2>&1 &)
sleep 7
cat vsd.log | tail -1 | cut -c1-60
