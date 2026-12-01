#!/bin/sh
# reload the game under ?cast=new on my rig Chrome (port 9888) and load the cast bench
cd "$(dirname "$0")/../.." || exit 1
node tools/rig/boot.mjs --port=9888 --label=fixcast --url="http://localhost:8788/games/colosseum/index.html?cast=${1:-new}&rscale=1" 2>&1 | grep -i "error\|COMPLETE" | head -5
