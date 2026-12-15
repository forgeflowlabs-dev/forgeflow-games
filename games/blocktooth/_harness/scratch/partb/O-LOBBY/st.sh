#!/bin/bash
# print a one-line state of each given client: st.sh A B
cd "$(dirname "$0")"
for c in "$@"; do
python s.py "{\"c\":\"$c\",\"op\":\"js\",\"code\":\"() => { const o=window.__BTONLINE__; const d=o&&o.debug(); if(!d) return document.body.dataset.screen+' no-online'; return [document.body.dataset.screen, 'seat'+d.seat, 'tick'+d.tick, 'conf'+d.confirmed, d.state, 'auth='+(d.authority===d.self?'ME':'other'), 'ep'+d.epoch, 'mism'+d.mismatches, 'chk'+d.checkpoints, 'rtt'+Math.round(d.rtt), 'lead'+d.lead, 'late'+d.lateSeen, 'bots='+d.bots.map(b=>b?1:0).join(''), 'fps'+window.__BT__.state().fps, 'conn='+d.connection, d.finished?'FIN':'' ].join(' '); }\"}" --wait 30 | python -c "import sys,json; r=json.loads(sys.stdin.read()); print('$c', r.get('res', r))"
done
