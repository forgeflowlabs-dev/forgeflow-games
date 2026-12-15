#!/usr/bin/env python
"""B-VIEW scratch driver: open BLOCKTOOTH in VS PRACTICE on my own vite, take screenshots, print a state digest.

    python vsshot.py --base http://localhost:5397/ --headless --seconds 6 --name first [--url-extra k=v,...]
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "_harness"))
from common import Session, add_common_args, build_url, diag_problems, print_diagnostics  # noqa: E402

OUT = os.path.join(HERE, "shots")

DIGEST_JS = r"""
() => {
  const B = window.__BT__; if (!B) return null;
  const s = B.state();
  const W = B.world;
  const o = { screen: s.screen, t: s.t, tick: s.tick, fps: s.fps };
  if (W && W.players) {
    o.mode = W.mode; o.view = W.view; o.cur = W.cur;
    if (W.vs) o.vs = { phase: W.vs.phase, clock: W.t - W.vs.startT, crown: W.vs.crown, ring: { r: W.vs.ring.r, step: W.vs.ring.step },
                       tenders: W.vs.tenders.map(t => t.state), winner: W.vs.winner };
    o.players = W.players.map(p => ({ slot: p.slot, titan: p.titanId, lv: p.titan.level, rank: p.titan.rank, hp: Math.round(p.titan.hp), alive: p.titan.alive,
      x: Math.round(p.titan.x), z: Math.round(p.titan.z), elim: p.vs.eliminated, ev: p.vs.evictions, ko: p.vs.koCount, rail: p.rail.open }));
  }
  return o;
}
"""


def main():
    ap = argparse.ArgumentParser()
    add_common_args(ap)
    ap.add_argument("--titan", default="molo")
    ap.add_argument("--biome", default="grideast")
    ap.add_argument("--seed", type=int, default=1337)
    ap.add_argument("--seconds", type=float, default=6.0)
    ap.add_argument("--name", default="vs")
    ap.add_argument("--url-extra", default="bots=regular")
    ap.add_argument("--js", default="", help="JS to run after the match started (an arrow fn string)")
    ap.add_argument("--shots", type=int, default=2)
    args = ap.parse_args()
    args.no_serve = True
    extra = dict(kv.split("=", 1) for kv in args.url_extra.split(",") if "=" in kv)
    url = build_url(args.base, autostart=1, dev=1, vs=1, titan=args.titan, biome=args.biome, seed=args.seed, quality=args.quality or 1, **extra)
    os.makedirs(OUT, exist_ok=True)
    print("URL", url)
    with Session(args, "vsshot") as sess:
        sess.goto(url)
        if not sess.wait_bt(60):
            print("NO __BT__")
        ok, scr = sess.wait_screen(("play",), 120)
        print("screen", ok, scr)
        time.sleep(0.6)
        print("digest0", json.dumps(sess.safe_js(DIGEST_JS)))
        if args.js:
            r = sess.safe_js(args.js)
            print("js ->", json.dumps(r)[:600])
        step = args.seconds / max(1, args.shots)
        for i in range(args.shots):
            time.sleep(step)
            path = os.path.join(OUT, "%s_%d.png" % (args.name, i))
            okshot = sess.screenshot(path, timeout_s=60)
            print("shot", okshot, path, sess.page_errors[-2:])
            print("digest%d" % (i + 1), json.dumps(sess.safe_js(DIGEST_JS)))
        d = sess.diagnostics()
        print_diagnostics(d)
        print("PROBLEMS", diag_problems(d))


if __name__ == "__main__":
    main()
