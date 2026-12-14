#!/bin/bash
# two clients: A creates a room, B joins it; returns when A's lobby shows both seats. usage: room2.sh <ns> [A-titan] [B-titan]
cd "$(dirname "$0")"
NS=${1:-t3}
python s.py --seq "[{\"c\":\"C\",\"op\":\"open\"},{\"c\":\"D\",\"op\":\"open\"},{\"c\":\"C\",\"op\":\"goto\",\"url\":\"?dev=1&quality=0&ns=$NS&autostart=1&online=create&titan=${2:-molo}&name=CARA\",\"timeout\":300}]" --wait 400 || exit 1
for i in $(seq 1 60); do
  CODE=$(python s.py '{"c":"C","op":"js","code":"() => window.__BTONLINE__ && window.__BTONLINE__.match() && window.__BTONLINE__.match().session.room.room"}' | python -c "import sys,json; print(json.loads(sys.stdin.read()).get('res') or '')")
  [ -n "$CODE" ] && break; sleep 1
done
echo CODE=$CODE
python s.py --seq "[{\"c\":\"D\",\"op\":\"goto\",\"url\":\"?dev=1&quality=0&ns=$NS&autostart=1&online=join&room=$CODE&titan=${3:-voltkite}&name=DAVE\",\"timeout\":300}]" --wait 400
for i in $(seq 1 90); do
  N=$(python s.py '{"c":"C","op":"js","code":"() => document.querySelectorAll(\".bt-lob-seat:not(.open)\").length"}' | python -c "import sys,json; print(json.loads(sys.stdin.read()).get('res'))")
  [ "$N" = "2" ] && echo "both seats filled" && break; sleep 1
done
