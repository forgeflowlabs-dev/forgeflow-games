#!/usr/bin/env python
"""CRIT lane: SOLO spot-check with REAL keys only: title -> Enter -> titan -> Enter -> city -> Enter -> (slate/loading Enter) -> play ~2 min.
Observation only (no cheats). Logs screens, level-ups, drafts, fps, VS-leak checks (no VS DOM in solo), errors; screenshots to shots/solo_*.png"""
import argparse
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(BT, "_harness"))
import common  # noqa: E402
from common import Session, add_common_args, diag_problems, world_to_keys  # noqa: E402
from playtest import OBS_JS  # noqa: E402

SHOTS = os.path.join(HERE, "shots")
LOG = os.path.join(HERE, "solo_timeline.log")
T0 = time.time()


def log(msg):
    line = "[%s +%4.0fs] %s" % (time.strftime("%H:%M:%S"), time.time() - T0, msg)
    print(line, flush=True)
    open(LOG, "a", encoding="utf-8").write(line + "\n")


LEAK_JS = r"""() => { const q = (s) => document.querySelectorAll(s).length;
  const W = window.__H_W__ && window.__H_W__();
  return { mode: W && W.mode, players: W && W.players ? W.players.length : null, vsObj: !!(W && W.vs),
    vsDom: q('[class*="bt-vs"]'), seatCards: q('[class*="seatcard"], [class*="seat-card"]'), rail: q('[class*="rail"]'),
    text: (document.body.innerText || '').toUpperCase().includes('HOSTILE TAKEOVER') }; }"""


def main():
    ap = argparse.ArgumentParser()
    add_common_args(ap)
    ap.add_argument("--angle", default="")
    ap.add_argument("--seconds", type=float, default=125.0)
    args = ap.parse_args()
    args.no_serve = True
    if args.angle:
        common.FLAGS[:] = [f.replace("d3d11", args.angle) for f in common.FLAGS]
    sess = Session(args, "critsolo")
    sess.start()
    summ = {"screens": [], "levels": [], "drafts": 0, "fps": []}
    try:
        sess.goto(args.base + "?dev=1&quality=0", timeout_s=600)
        sess.wait_bt(120)
        ok, scr = sess.wait_screen(("title",), 120)
        log("title reached %s" % ok)
        sess.screenshot(os.path.join(SHOTS, "solo_00_title.png"))
        last = None
        t_menu = time.time()
        n = 0
        while time.time() - t_menu < 90:
            scr = sess.screen()
            if scr != last:
                log("screen -> %s" % scr)
                summ["screens"].append(scr)
                if scr in ("select",):
                    time.sleep(1.0)
                    sess.screenshot(os.path.join(SHOTS, "solo_01_%s_%d.png" % (scr, n)))
                    n += 1
                last = scr
            if scr == "play":
                break
            if scr in ("title", "select", "slate", "loading", "briefing", "intro"):
                sess.press("Enter")
                time.sleep(1.2)
            else:
                time.sleep(0.4)
        scr = sess.screen()
        log("menus done, screen=%s" % scr)
        if scr != "play":
            summ["fatal"] = "never reached play (screen=%s)" % scr
            return 2
        t_start = time.time()
        next_shot = t_start + 3
        shot_n = 0
        last_space = last_shift = 0.0
        prev_lv = None
        detour_until = 0.0
        detour = (0.0, 0.0)
        prog_t = time.time()
        prog_pos = None
        banned = []
        leak = None
        while time.time() - t_start < args.seconds:
            now = time.time()
            banned = [b for b in banned if b[2] > now]
            obs = sess.safe_js(OBS_JS, {"banned": [[b[0], b[1]] for b in banned]})
            s = (obs or {}).get("s") if isinstance(obs, dict) else None
            if not isinstance(s, dict):
                time.sleep(0.1)
                continue
            scr = s.get("screen")
            if scr in ("draft",):
                summ["drafts"] += 1
                sess.release_all()
                sess.screenshot(os.path.join(SHOTS, "solo_draft_%d.png" % summ["drafts"]))
                sess.press("Digit1")
                log("solo modal DRAFT opened -> pressed 1 (solo draft pauses sim as before)")
                time.sleep(0.8)
                continue
            if scr == "pause":
                sess.release_all()
                sess.press("Escape")
                time.sleep(0.5)
                continue
            if scr not in ("play",):
                sess.release_all()
                if scr in ("end", "slate", "loading"):
                    log("screen %s during solo spot-check" % scr)
                    break
                time.sleep(0.2)
                continue
            if leak is None and now - t_start > 5:
                leak = sess.safe_js(LEAK_JS)
                log("VS-leak check in solo: %s" % json.dumps(leak))
                summ["leak"] = leak
            T = obs.get("t") or {}
            lv = s.get("level") if s.get("level") is not None else None
            if lv is not None and lv != prev_lv:
                log("level %s (t=%.0fs)" % (lv, now - t_start))
                summ["levels"].append(lv)
                prev_lv = lv
            tx, tz = T.get("x"), T.get("z")
            H = T.get("height") or 1.2
            threat = obs.get("threat")
            dx = dz = 0.0
            if threat:
                dx, dz = threat["dx"], threat["dz"]
            elif now < detour_until:
                dx, dz = detour
            elif obs.get("food") and isinstance(tx, (int, float)):
                f = obs["food"]
                dx, dz = f["x"] - tx, f["z"] - tz
            else:
                a = (now - t_start) * 0.35
                dx, dz = math.sin(a), math.cos(a)
            bd = obs.get("bounds")
            if bd and isinstance(tx, (int, float)):
                edge = max(4.0, 2 * H)
                if tx < bd["minX"] + edge: dx = abs(dx) + 0.5
                if tx > bd["maxX"] - edge: dx = -abs(dx) - 0.5
                if tz < bd["minZ"] + edge: dz = abs(dz) + 0.5
                if tz > bd["maxZ"] - edge: dz = -abs(dz) - 0.5
            keys = world_to_keys(dx, dz) or ({"KeyW"} if (dx or dz) else set())
            sess.hold(keys)
            if prog_pos is None:
                prog_pos, prog_t = (tx, tz), now
            elif now - prog_t >= 1.5:
                if isinstance(tx, (int, float)) and prog_pos[0] is not None and keys:
                    if math.hypot(tx - prog_pos[0], tz - prog_pos[1]) < max(1.0, 0.4 * H) and not threat:
                        mag = math.hypot(dx, dz) or 1.0
                        sgn = 1 if int(now) % 2 else -1
                        detour = (-dz / mag * sgn, dx / mag * sgn)
                        detour_until = now + 1.0
                        f = obs.get("food")
                        if f:
                            banned.append((f["x"], f["z"], now + 12.0))
                prog_pos, prog_t = (tx, tz), now
            cd = T.get("abilityCd")
            if (cd is not None and cd <= 0 and now - last_space > 1.0):
                sess.press("Space")
                last_space = now
            ch = T.get("dashCharges")
            if now - last_shift > 5.0 and (ch is None or ch >= 1):
                sess.press("Shift")
                last_shift = now
            if s.get("fps"):
                summ["fps"].append(s["fps"])
            if now >= next_shot:
                sess.screenshot(os.path.join(SHOTS, "solo_play_%02d.png" % shot_n))
                shot_n += 1
                next_shot = now + 25
            time.sleep(0.08)
        sess.release_all()
        st = sess.state() or {}
        summ["final"] = {k: st.get(k) for k in ("screen", "level", "floorsEaten", "propsEaten", "fps", "t", "tick")}
        log("final state %s" % json.dumps(summ["final"]))
        d = sess.diagnostics()
        summ["diag"] = diag_problems(d)
        log("DIAG problems: %s" % json.dumps(summ["diag"])[:600])
        if summ["fps"]:
            log("fps min %.0f avg %.0f" % (min(summ["fps"]), sum(summ["fps"]) / len(summ["fps"])))
    finally:
        sess.release_all()
        json.dump(summ, open(os.path.join(HERE, "solo_summary.json"), "w"), indent=1, default=str)
        sess.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
