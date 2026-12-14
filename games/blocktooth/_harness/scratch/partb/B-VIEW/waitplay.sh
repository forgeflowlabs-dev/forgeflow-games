#!/bin/bash
# waits up to ~95 s for screen=play; prints the screen
cd "$(dirname "$0")"
for i in $(seq 1 9); do
  r=$(python send.py '{"op":"js","code":"() => window.__BT__.state().screen"}' --wait 30 | grep -o '"res": "[a-z]*"')
  echo "$(date +%H:%M:%S) $r"
  if echo "$r" | grep -q play; then exit 0; fi
  sleep 6
done
exit 1
