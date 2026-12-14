#!/usr/bin/env python
"""GATE scratch: VS PRACTICE end card screenshots (dev cheat vs.dev.end) -> GATE/shots_lobby/ec_*.png (READ them)."""
import argparse
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "_harness"))
import common as C  # noqa: E402

OUT = os.path.join(HERE, "shots_lobby")


def main():
    ap = argparse.ArgumentParser()
    C.add_common_args(ap)
    ap.set_defaults(width=1600, height=900)
    args = ap.parse_args()
    rc = 0
    for tag, winner in (("win", 0), ("botwin", 2)):
        with C.Session(args, "ec_" + tag) as s:
            s.goto("%s?dev=1&quality=0&autostart=1&mode=vs&bots=regular&titan=molo&biome=grideast&seed=5" % args.base)
            s.wait_bt(120)
            t0 = time.time()
            while time.time() - t0 < 60 and s.screen() != "play":
                try:
                    s.press("Enter")
                except Exception:
                    pass
                time.sleep(1)
            print(tag, "screen", s.screen(), flush=True)
            time.sleep(3)
            s.js("(w) => window.__BT__.vs.dev.end(w)", winner)
            time.sleep(7)
            p = os.path.join(OUT, "ec_%s.png" % tag)
            s.screenshot(p)
            body = s.js("() => document.body.innerText").upper()
            print(tag, "text:", body[:600].replace("\n", " | "), flush=True)
            d = C.diag_problems(s.diagnostics())
            print(tag, "diag problems:", d[:3] if d else "none", flush=True)
            if d:
                rc = 1
    return rc


if __name__ == "__main__":
    sys.exit(main())
