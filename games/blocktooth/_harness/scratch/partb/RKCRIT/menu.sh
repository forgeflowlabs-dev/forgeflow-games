#!/bin/bash
# usage: menu.sh <client> <ns> <name> <titanRightPresses> <action: quick|create|join> [code]
cd "$(dirname "$0")"
C=$1; NS=$2; NAME=$3; RP=$4; ACT=$5; CODE=$6
SEQ='[{"c":"'$C'","op":"open","w":1280,"h":720},{"c":"'$C'","op":"goto","url":"?dev=1&quality=0&ns='$NS'&name='$NAME'","timeout":300},{"c":"'$C'","op":"click","x":791,"y":576},{"op":"sleep","s":1.5}'
for i in $(seq 1 $RP); do SEQ="$SEQ"',{"c":"'$C'","op":"press","key":"ArrowRight"},{"op":"sleep","s":0.4}'; done
SEQ="$SEQ"',{"c":"'$C'","op":"press","key":"Enter"},{"op":"sleep","s":1.5},{"c":"'$C'","op":"press","key":"Enter"},{"op":"sleep","s":3}'
case $ACT in
 quick) SEQ="$SEQ"',{"c":"'$C'","op":"click","x":525,"y":282}';;
 create) SEQ="$SEQ"',{"c":"'$C'","op":"click","x":525,"y":364}';;
 join) SEQ="$SEQ"',{"c":"'$C'","op":"click","x":525,"y":446},{"op":"sleep","s":1.5},{"c":"'$C'","op":"type","text":"'$CODE'","delay":120},{"c":"'$C'","op":"press","key":"Enter"}';;
esac
SEQ="$SEQ"']'
python s.py --seq "$SEQ" --wait 300 | tail -1
