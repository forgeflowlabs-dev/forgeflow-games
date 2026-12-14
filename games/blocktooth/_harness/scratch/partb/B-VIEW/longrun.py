#!/usr/bin/env python
"""Natural VS match watcher (no cheats except none): samples the VS state + DOM digest every 15 s, a screenshot every 60 s,
until the end card appears or 12 minutes pass. Appends to longrun.log. Requires vsd.py to be in a VS match already."""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import send  # noqa: E402

LOG = os.path.join(HERE, "longrun.log")

JS = """() => { const B = window.__BT__; const v = B.vs.state(); const d = B.vs.dom(); const s = B.state();
  return v ? { screen: s.screen, fps: s.fps, phase: v.phase, clock: Math.round(v.clock), view: v.view, mode: v.mode, crown: v.crown, winner: v.winner,
    ring: Math.round(v.ring.r), tenders: v.tenders.map(t => t.state).join(','), cam: Math.round(v.camera.dist) + 'x' + v.camera.widen.toFixed(2),
    seats: v.seats.map(x => x.slot + ':' + x.level + (x.alive ? '' : 'D') + (x.eliminated ? 'E' : '') + ' ev' + x.evictions + ' ko' + x.koCount).join(' | '),
    feed: d.feed.slice(0, 3), plates: d.plates, rail: d.railOn, stamp: d.stampOn, spec: d.specOn, warn: d.warnOn } : { screen: s.screen }; }"""


def say(msg):
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(time.strftime("%H:%M:%S ") + msg + "\n")


def main():
    t0 = time.time()
    n = 0
    say("longrun start")
    while time.time() - t0 < 12 * 60:
        i = send.send({"op": "js", "code": JS})
        r = send.wait(i, 60)
        say(json.dumps(r.get("res"))[:900] if r.get("ok") else "ERR " + json.dumps(r)[:300])
        res = r.get("res") or {}
        if res.get("screen") == "end":
            i = send.send({"op": "shot", "name": "long_end"})
            send.wait(i, 90)
            say("end card reached")
            break
        n += 1
        if n % 4 == 0:
            i = send.send({"op": "shot", "name": "long_%02d" % (n // 4)})
            send.wait(i, 90)
        time.sleep(12)
    i = send.send({"op": "diag"})
    r = send.wait(i, 30)
    say("diag " + json.dumps(r.get("res"))[:1500])
    say("longrun done")


if __name__ == "__main__":
    main()
