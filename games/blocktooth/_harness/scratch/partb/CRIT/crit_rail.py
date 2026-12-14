#!/usr/bin/env python
"""CRIT: CARD RAIL edge cases with REAL keys: R reroll, auto-pick after ~12 s of ignoring the rail, rail during movement. Observation only."""
import argparse, json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
BT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(BT, "_harness")); sys.path.insert(0, os.path.join(BT, "_harness", "vs"))
import common  # noqa
from common import Session, add_common_args  # noqa
from vsmenu import goto_vs_practice, vs_obs, page_text  # noqa

SHOTS = os.path.join(HERE, "shots")
T0 = time.time()
def log(m):
    line = "[%s +%3.0fs] %s" % (time.strftime("%H:%M:%S"), time.time() - T0, m)
    print(line, flush=True); open(os.path.join(HERE, "rail_timeline.log"), "a", encoding="utf-8").write(line + "\n")

RAIL_JS = r"""() => { const W = window.__H_W__(); const B = window.__BT__; const p = W.players[W.view]; const d = B.vs.dom(); const st = B.vs.state();
  return { clock: st.clock, phase: st.phase, rail: st.seats[st.local].rail, owned: p.upgrades && p.upgrades.owned ? JSON.stringify(p.upgrades.owned) : null,
           railCards: d.railCards, railOn: d.railOn, screen: B.state().screen }; }"""

def main():
    ap = argparse.ArgumentParser(); add_common_args(ap); ap.add_argument("--angle", default="")
    a = ap.parse_args(); a.no_serve = True
    s = Session(a, "critrail"); s.start()
    try:
        s.goto(a.base + "?dev=1&quality=0"); s.wait_bt(120)
        ok, det = goto_vs_practice(s, "molo", "grideast", log=log, timeout_s=200)
        log("menus %s" % ok)
        # wait for the first rail (opens in the countdown / at LV 2)
        t0 = time.time(); first = None
        while time.time() - t0 < 60:
            r = s.safe_js(RAIL_JS) or {}
            if r.get("railOn") or (r.get("rail") or {}).get("open"):
                first = r; break
            time.sleep(0.2)
        log("first rail: %s" % json.dumps(first)[:500])
        s.screenshot(os.path.join(SHOTS, "rail_a_open.png"))
        # R reroll
        s.press("KeyR"); time.sleep(0.8)
        r2 = s.safe_js(RAIL_JS) or {}
        log("after R: %s" % json.dumps(r2)[:500])
        s.screenshot(os.path.join(SHOTS, "rail_b_after_R.png"))
        s.press("KeyR"); time.sleep(0.8)
        r3 = s.safe_js(RAIL_JS) or {}
        log("after 2nd R: %s" % json.dumps(r3)[:500])
        # walk while ignoring the rail, see auto-pick
        s.hold({"KeyW"})
        tr = time.time(); last = None
        while time.time() - tr < 16:
            r = s.safe_js(RAIL_JS) or {}
            sig = (bool(r.get("railOn")), (r.get("rail") or {}).get("open"), r.get("owned"))
            if sig != last:
                log("t+%.1fs clock %.1f railOn=%s open=%s expireT=%s owned=%s screen=%s" % (time.time() - tr, r.get("clock", 0), r.get("railOn"), (r.get("rail") or {}).get("open"), (r.get("rail") or {}).get("expireT"), r.get("owned"), r.get("screen")))
                last = sig
            time.sleep(0.25)
        s.release_all()
        s.screenshot(os.path.join(SHOTS, "rail_c_after16s.png"))
        d = s.diagnostics(); log("diag console errors: %s" % (common.diag_problems(d)))
    finally:
        s.release_all(); s.close()

main()
