#!/usr/bin/env python
"""GROW-bar lock legibility at 1280x720 and 1920x1080 (critic, read-only).
Real menus from the title; cheat only SETS the level (6) and XP 1 short; the lock comes from a real eat (W held).
Shots: full frame + a crop of the GROW bar (DOM rect of [data-gate="grow-lock"] padded) at +0.5 s (EN ROUTE) and
after the gatekeeper arrives (BEAT STENCIL-1)."""
import argparse, json, os, sys, time
GAME = r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth"
sys.path.insert(0, os.path.join(GAME, "_harness"))
from common import Session, add_common_args, build_url, dismiss_slate, menus_to_slate, ensure_play  # noqa
from playtest_gate import DOM_JS  # noqa
HERE = os.path.dirname(os.path.abspath(__file__))

RECT_JS = r"""
() => { const g = document.querySelector('[data-gate="grow-lock"]'); if (!g) return null;
  let e = g; for (let i = 0; i < 3 && e.parentElement; i++) e = e.parentElement;
  const r = g.getBoundingClientRect(), p = e.getBoundingClientRect();
  const t = g.querySelector('.bt-gl-t'); const cs = t ? getComputedStyle(t) : null;
  return { x: r.x, y: r.y, w: r.width, h: r.height, px: p.x, py: p.y, pw: p.width, ph: p.height,
           font: cs ? cs.fontSize + ' ' + cs.fontWeight + ' ' + cs.fontFamily.slice(0, 40) : null,
           color: cs ? cs.color : null, text: t ? t.textContent : null, vw: innerWidth, vh: innerHeight }; }
"""


def main():
    ap = add_common_args(argparse.ArgumentParser())
    ap.add_argument("--tag", default="grow")
    args = ap.parse_args()
    args.base = "http://localhost:5283/"; args.no_serve = True
    out = os.path.join(HERE, args.tag); os.makedirs(out, exist_ok=True)
    logf = open(os.path.join(out, "log.txt"), "a", encoding="utf-8")
    t0 = time.time()

    def log(m):
        line = "[%6.1f] %s" % (time.time() - t0, m); print(line, flush=True); logf.write(line + "\n"); logf.flush()

    for (w, h) in ((1280, 720), (1920, 1080)):
        args.width, args.height = w, h
        S = Session(args, "grow")
        S.start()
        try:
            S.goto(build_url(args.base, dev=1, seed=321))
            S.wait_bt(90); S.wait_screen(("title",), 60); time.sleep(1.0)
            ok, nav = menus_to_slate(S, "molo", "grideast", log=log, snap=None, timeout_s=120)
            dismiss_slate(S, 30, "Enter")
            ok, v = S.cheat("level", 6); log("cheat level 6 -> %s" % ok)
            time.sleep(0.6); ensure_play(S, 8, log)
            S.js("() => { const T = window.__BT__.world.titan; T.xp = Math.max(0, T.xpToNext - 1); return T.xp; }")
            t_end = time.time() + 40
            locked = False
            k = 0
            while time.time() < t_end:
                scr = S.screen()
                if scr == "draft":
                    S.press("Digit1"); time.sleep(0.4); continue
                g = (S.state() or {}).get("gates") or {}
                if g.get("pending") or g.get("active"):
                    locked = True; break
                keys = [{"KeyW"}, {"KeyW", "KeyD"}, {"KeyD"}, {"KeyS", "KeyD"}, {"KeyS"}, {"KeyA"}][(k // 12) % 6]
                S.hold(keys); k += 1; time.sleep(0.1)
            S.release_all()
            log("%dx%d locked %s" % (w, h, locked))
            for dt, nm in ((0.5, "enroute"), (3.5, "beat")):
                time.sleep(dt if nm == "enroute" else 3.0)
                if S.screen() == "draft":
                    S.press("Digit1"); time.sleep(0.5)
                r = S.safe_js(RECT_JS); d = S.safe_js(DOM_JS)
                p = os.path.join(out, "grow_%d_%s.png" % (w, nm))
                S.screenshot(p)
                log("%s rect %s dom lock=%s kicker=%s" % (os.path.basename(p), json.dumps(r), (d or {}).get("lockText"), (d or {}).get("kicker")))
                if r:
                    try:
                        from PIL import Image
                        im = Image.open(p)
                        x0 = max(0, int(r["x"]) - 40); y0 = max(0, int(r["y"]) - 40)
                        x1 = min(im.width, int(r["x"] + r["w"]) + 40); y1 = min(im.height, int(r["y"] + r["h"]) + 40)
                        im.crop((x0, y0, x1, y1)).save(p.replace(".png", "_crop.png"))
                    except Exception as ex:
                        log("crop fail %s" % ex)
        finally:
            S.close()


if __name__ == "__main__":
    main()
