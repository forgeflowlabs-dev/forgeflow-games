#!/bin/bash
# (re)start the frozen dev server on :5285 and wait until it answers
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
powershell -NoProfile -Command '$c = Get-NetTCPConnection -LocalPort 5285 -State Listen -ErrorAction SilentlyContinue; if ($c) { $c | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force } }' >/dev/null 2>&1
BT_FROZEN=1 nohup npx vite --port 5285 --strictPort > _harness/scratch/fx2/CF/devserver.log 2>&1 &
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:5285/); [ "$c" = "200" ] && { echo "server up ($i s)"; exit 0; }; sleep 1; done
echo "server did not come up"; exit 1
