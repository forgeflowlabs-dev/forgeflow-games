#!/bin/bash
# usage: startvs.sh [titan-key-count] -> menus to a VS match (waits for 'play' up to ~9 min across calls)
cd "$(dirname "$0")"
python send.py '{"op":"goto","url":"?dev=1&quality=0","wait":"title","timeout":300}' --wait 100 || exit 1
python send.py --seq '[{"op":"sleep","s":1.5},{"op":"press","key":"v"},{"op":"sleep","s":3},{"op":"press","key":"Enter"},{"op":"sleep","s":1.5},{"op":"press","key":"Enter"},{"op":"sleep","s":2}]' --wait 60
