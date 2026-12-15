#!/bin/bash
# restart own vite on :5601 (BT_FROZEN: no file watching, so edits need a restart)
cd "$(dirname "$0")/../../../.."
vp=$(netstat -ano | grep "LISTENING" | grep ":5601" | awk '{print $5}' | head -1); [ -n "$vp" ] && taskkill //PID $vp //T //F > /dev/null 2>&1
sleep 1
(BT_FROZEN=1 nohup node_modules/.bin/vite --port 5601 --strictPort > _harness/scratch/partb/O-POLISH/vite5601.log 2>&1 &)
for i in $(seq 1 40); do if curl -s -m 3 -o /dev/null -w "%{http_code}" http://localhost:5601/ | grep -q 200; then echo vite up; break; fi; sleep 2; done
