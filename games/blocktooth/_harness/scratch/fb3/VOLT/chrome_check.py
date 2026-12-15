#!/usr/bin/env python
"""VOLT lane fb3: real-key Chrome check of RECAST: DETONATE on the HUD (port 5604, dev server started by the caller).
Shift x2 (real keys) lays LIVE WIRES, Space (real key) detonates; reads __BT__.state() + the HUD's active-cd node,
screenshots right after the press (detonation visible + SPACE cooling), mid-cooldown, and after it is ready again.
  python chrome_check.py [vulkan]
"""
import json, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", ".."))
from common import FLAGS, INIT_JS  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "chrome")
os.makedirs(OUT, exist_ok=True)
flags = list(FLAGS)
if len(sys.argv) > 1 and sys.argv[1] == "vulkan":
    flags = [f if not f.startswith("--use-angle") else "--use-angle=vulkan" for f in flags]
URL = "http://localhost:5604/?dev=1&titan=voltkite&biome=grideast&seed=7&autostart=1&noslate=1"
HUD_JS = r"""() => {
  const B = window.__BT__, s = B.state(), W = window.__H_W__();
  const a = document.querySelector('.bt-active'), cd = document.querySelector('[data-v2="active-cd"]');
  const sw = a ? a.querySelector('.bt-sw i') : null;
  return { screen: s.screen, t: W ? +W.t.toFixed(2) : null, abilityCd: W ? +W.titan.abilityCd.toFixed(2) : null,
    wires: W ? W.titan.kit.wires : null, shield: W ? +W.upgrades.shield.toFixed(1) : null,
    hudReady: a ? a.classList.contains('ready') : null, hudCd: cd ? cd.textContent : null,
    sweepBg: sw ? getComputedStyle(sw).backgroundColor : null,
    ev: Object.assign({}, window.__H_EV__.counts) };
}"""
log = []
def P(*a):
    s = " ".join(str(x) for x in a); print(s, flush=True); log.append(s)

with sync_playwright() as pw:
    br = pw.chromium.launch(channel="chrome", headless=False, args=flags)
    pg = br.new_page(viewport={"width": 1600, "height": 900})
    pg.add_init_script(INIT_JS)
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL, wait_until="domcontentloaded", timeout=120000)
    t0 = time.time()
    while time.time() - t0 < 240:
        try:
            st = pg.evaluate("() => window.__BT__ && window.__BT__.state().screen")
        except Exception:
            st = None
        if st == "play":
            break
        if st in ("title", "select", "slate"):
            pg.keyboard.press("Enter")
        time.sleep(1)
    P("screen", st, "after", round(time.time() - t0, 1), "s")
    pg.evaluate("() => { const c = window.__BT__.cheat; c.god(true); }")
    time.sleep(3)
    P("before", json.dumps(pg.evaluate(HUD_JS)))
    pg.screenshot(path=os.path.join(OUT, "0_ready.png"))
    # real keys: two lunges (each lays a LIVE WIRE), walking right between them
    pg.keyboard.down("KeyD"); time.sleep(0.4)
    pg.keyboard.press("ShiftLeft"); time.sleep(0.5)
    pg.keyboard.press("ShiftLeft"); time.sleep(0.4)
    pg.keyboard.up("KeyD"); time.sleep(0.2)
    pre = pg.evaluate(HUD_JS); P("wires laid", json.dumps(pre))
    pg.keyboard.press("Space")
    time.sleep(0.12)
    pg.screenshot(path=os.path.join(OUT, "1_press.png"))
    post = pg.evaluate(HUD_JS); P("after press", json.dumps(post))
    time.sleep(0.5)
    pg.screenshot(path=os.path.join(OUT, "1b_press.png"))
    # a second real Space while cooling must do nothing
    ev_before = dict(pg.evaluate(HUD_JS)["ev"])
    pg.keyboard.press("Space"); time.sleep(0.3)
    mid = pg.evaluate(HUD_JS); P("2nd press while cooling", json.dumps(mid))
    P("  wireDetonate", ev_before.get("wireDetonate", 0), "->", mid["ev"].get("wireDetonate", 0),
      "| explosion", ev_before.get("explosion", 0), "->", mid["ev"].get("explosion", 0),
      "| ability", ev_before.get("ability", 0), "->", mid["ev"].get("ability", 0))
    time.sleep(3)
    pg.screenshot(path=os.path.join(OUT, "2_cooling.png"))
    P("mid-cooldown", json.dumps(pg.evaluate(HUD_JS)))
    time.sleep(5.5)
    pg.screenshot(path=os.path.join(OUT, "3_ready_again.png"))
    P("ready again", json.dumps(pg.evaluate(HUD_JS)))
    P("page errors", errs[:5])
    br.close()
open(os.path.join(OUT, "log.txt"), "w", encoding="utf-8").write("\n".join(log))
