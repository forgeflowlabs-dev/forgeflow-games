#!/bin/bash
# start the frozen dev server on :5178 (Gate-3); refuse if the port is already taken (never kill a foreign server)
cd "/c/Users/TestRun/Claude Claw/forgeflow-games/games/blocktooth"
if netstat -ano | grep -qE '[:.]5178 .*LISTENING'; then echo "port 5178 busy (not mine) - abort"; exit 2; fi
BT_FROZEN=1 nohup npx vite --port 5178 --strictPort > _harness/scratch/fx2/G3/devserver.log 2>&1 &
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:5178/); [ "$c" = "200" ] && { echo "server up ($i s)"; netstat -ano | grep -E '[:.]5178 .*LISTENING'; exit 0; }; sleep 1; done
echo "server did not come up"; exit 1
