#!/usr/bin/env python
"""BLOCKTOOTH DIFFICULTY end-to-end (real keys): the selector on the DROP IN screen, persistence across reloads,
the world really runs the chosen difficulty, and a short play with WASD held. REAL keyboard input only; __BT__ / __H_W__
are used for OBSERVATION only.

    python _harness/difficulty_e2e.py [--seconds 20] [--viewport 1280x720|390x844] [--headless]

For each difficulty in a walk (casual, normal, hard, nightmare, then casual again): title -> select -> titan Enter ->
(step 2) Down, Down to the DIFFICULTY row -> Left/Right until the row reads the wanted name -> Enter (DROP IN) -> slate
dismissed by a key -> play N s with the keys held -> assert world.difficulty, the HUD badge, 0 console errors.
Between runs the page is RELOADED: on the next visit to step 2 the row must already show the previous choice (the
persistence check), and localStorage 'blocktooth.settings.v1' must hold it. Exit 0 = all checks pass.
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (Session, add_common_args, build_url, diag_problems, dismiss_slate, save_report, SHOTS)  # noqa: E402

NAMES = ["CASUAL", "NORMAL", "HARD", "NIGHTMARE"]
ROW_JS = "() => { const v = document.querySelector('.bt2-diffval b'); const r = document.querySelector('.bt2-diffrow');" \
         " return { name: v ? v.textContent : null, visible: !!(r && r.offsetParent !== null), focus: !!(r && r.classList.contains('is-focus')) }; }"
WORLD_JS = "() => { const W = window.__H_W__ && window.__H_W__(); if (!W) return null; return { diff: W.difficulty, hp: W.titan.hp, maxHp: W.titan.maxHp, wound: W.titan.wound, t: W.t, rank: W.titan.rank, kills: W.titan.kills, alive: W.titan.alive, result: W.run.result }; }"
HUD_JS = "() => { const b = document.querySelector('.bt2-diffline .bt2-diffbadge'); return b ? b.textContent : null; }"


def main():
    ap = argparse.ArgumentParser()
    add_common_args(ap)
    ap.add_argument("--seconds", type=float, default=20.0)
    ap.add_argument("--viewport", default=None, help="WxH, e.g. 390x844 (phone)")
    ap.add_argument("--seed", type=int, default=3)
    ap.add_argument("--tag", default="desk")
    args = ap.parse_args()
    if args.viewport:
        args.width, args.height = [int(x) for x in args.viewport.lower().split("x")]
    walk = ["casual", "normal", "hard", "nightmare", "casual"]
    results, fails = [], []

    def check(ok, msg):
        (results if ok else fails).append(msg)
        print(("  PASS " if ok else "  FAIL ") + msg)

    with Session(args, "difficulty_e2e") as sess:
        url = build_url(args.base, dev=1, seed=args.seed, noslate=None)
        sess.goto(url)
        if not sess.wait_bt(60):
            print("could not start: __BT__ missing"); return 2
        prev = None
        for i, want in enumerate(walk):
            print("== run %d: choose %s (prev %s)" % (i + 1, want, prev))
            if i > 0:
                sess.release_all()
                sess.goto(url)                    # RELOAD: persistence must come from localStorage
                sess.wait_bt(60)
            ok, scr = sess.wait_screen(("title", "select"), 60)
            if scr == "title":
                time.sleep(0.8)
                for _ in range(10):
                    if sess.screen() != "title":
                        break
                    sess.press("Enter"); time.sleep(0.9)
                sess.wait_screen(("select",), 20)
            time.sleep(1.2)
            sess.press("Enter"); time.sleep(0.9)            # step 1 -> step 2 (titan: first card, MOLO)
            sess.press("ArrowDown"); time.sleep(0.2); sess.press("ArrowDown"); time.sleep(0.3)
            row = sess.js(ROW_JS)
            check(bool(row and row["visible"] and row["focus"]), "run %d: DIFFICULTY row visible and focused with Down x2 (%s)" % (i + 1, row))
            shown = row["name"] if row else None
            if prev is not None:
                check(shown == prev.upper(), "run %d: persisted across reload: row shows %s (want %s)" % (i + 1, shown, prev.upper()))
            else:
                check(shown == "NORMAL", "run 1: default is NORMAL (row shows %s)" % shown)
            if i == 0:
                sess.screenshot(os.path.join(SHOTS, "diff_select_%s.png" % args.tag))
            # step to the wanted difficulty with real arrow keys
            cur = NAMES.index(shown) if shown in NAMES else 1
            tgt = NAMES.index(want.upper())
            for _ in range(8):
                if cur == tgt:
                    break
                d = (tgt - cur) % 4
                sess.press("ArrowRight" if d <= 2 else "ArrowLeft"); time.sleep(0.25)
                row = sess.js(ROW_JS); cur = NAMES.index(row["name"]) if row and row["name"] in NAMES else cur
            check(cur == tgt, "run %d: arrows selected %s" % (i + 1, want.upper()))
            if i == 3:
                sess.screenshot(os.path.join(SHOTS, "diff_select_nightmare_%s.png" % args.tag))
            sess.press("Enter")                              # DROP IN
            ok, scr = sess.wait_screen(("slate", "play", "loading"), 60)
            ok2, scr2 = dismiss_slate(sess, 30)
            check(ok2, "run %d: reached play (%s)" % (i + 1, scr2))
            # play: hold W + D for a while, press Space + Shift now and then
            t0 = time.time(); hp_min = None
            sess.hold({"w"}); tt = 0
            while time.time() - t0 < args.seconds:
                time.sleep(0.5); tt += 0.5
                if int(tt) % 3 == 0:
                    sess.hold({"w", "d"})
                else:
                    sess.hold({"w"})
                if int(tt) % 5 == 0:
                    sess.press("Space")
            sess.release_all()
            W = sess.js(WORLD_JS)
            check(bool(W) and W["diff"] == want, "run %d: world.difficulty == %s (%s)" % (i + 1, want, W))
            badge = sess.js(HUD_JS)
            check(badge == want.upper(), "run %d: HUD badge reads %s (%s)" % (i + 1, want.upper(), badge))
            if i in (1, 3):
                sess.screenshot(os.path.join(SHOTS, "diff_play_%s_%s.png" % (want, args.tag)))
            st = sess.safe_js("() => { try { return JSON.parse(localStorage.getItem('blocktooth.settings.v1')||'{}'); } catch(e) { return {}; } }") or {}
            check(st.get("difficulty") == want, "run %d: localStorage settings.difficulty == %s (%s)" % (i + 1, want, st.get("difficulty")))
            prev = want
        d = sess.diagnostics()
        probs = diag_problems(d)
        check(not probs, "0 console/page errors, 0 shader diagnostics (%s)" % (probs[:3],))
    print("\nDIFFICULTY E2E (%s %dx%d): %d pass, %d fail" % (args.tag, args.width, args.height, len(results), len(fails)))
    save_report("difficulty_e2e_" + args.tag, {"pass": results, "fail": fails}, args.base, args.report_dir)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
