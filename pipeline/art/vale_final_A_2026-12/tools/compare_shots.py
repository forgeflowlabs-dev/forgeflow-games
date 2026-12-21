"""vale_final_A copy (2026-12-19). OLD vs NEW in the local VALE copy at the game's own camera (no zoom): idle, run, attack.
usage: python -I compare_shots.py <fighter> <old|new> [tag]   -> shots/cmp_<fighter>_<old|new><tag>_<state>.png"""
import re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
FID, WHICH = sys.argv[1], sys.argv[2]
TAG = sys.argv[3] if len(sys.argv) > 3 else ""
NAME = {"burdam": "Burdam", "ervet": "Ervet", "hesmi": "Hesmi"}[FID]
URL = "http://localhost:8765/pipeline/art/vale_final_A_2026-12/live/site/index.html?tier=high" + ("" if WHICH == "new" else "&cat=" + WHICH)   # vale_final_A: own site copy, High graphics forced (?tier=high)
OUT = Path(__file__).resolve().parent.parent / "shots"
W, H = 1600, 900
import os
GPU = ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--force_high_performance_gpu"] if os.environ.get("CMP_GPU", "0") == "1" else ["--ignore-gpu-blocklist"]
ARGS = GPU + ["--window-position=0,0",
        "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion"]
with sync_playwright() as p:
    # 2026-12-17: Playwright's bundled Chromium 145 renders lit surfaces BLACK when the High/Medium AO pass runs;
    # Edge draws them lit (coordinator relay). CMP_EDGE=0 = the bundled Chromium.
    b = p.chromium.launch(headless=False, args=ARGS, **({"channel": "msedge"} if os.environ.get("CMP_EDGE", "1") == "1" else {}))
    pg = b.new_context(viewport={"width": W, "height": H}).new_page()
    logs = []
    pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
    pg.on("response", lambda r: logs.append(f"[http {r.status}] {r.url}") if r.status >= 400 else None)
    pg.on("requestfailed", lambda r: logs.append(f"[reqfail] {r.url} {r.failure}"))
    shot = lambda s: pg.screenshot(path=str(OUT / f"cmp_{FID}_{WHICH}{TAG}_{s}.png"))
    pg.goto(URL); pg.wait_for_timeout(6000)
    for _ in range(4):
        if pg.get_by_text("Sparring practice", exact=False).count():
            break
        pg.keyboard.press("Escape"); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name=re.compile("^Sparring practice")).first.click(timeout=15000); pg.wait_for_timeout(2000)
    pg.get_by_text("Start practice", exact=False).first.click(timeout=10000); pg.wait_for_timeout(2500)
    pg.get_by_role("button", name=f"{NAME}, ").first.click(timeout=10000); pg.wait_for_timeout(1500)
    pg.get_by_text("Lock in", exact=False).first.click(timeout=10000); pg.wait_for_timeout(4000)
    pg.get_by_text("Lock in", exact=False).first.click(timeout=10000)
    for _ in range(60):
        if pg.get_by_text("PRACTICE BENCH", exact=False).count():
            break
        pg.wait_for_timeout(1000)
    # the world is black until the pre-match countdown ("The match begins in 0:18") ends
    for _ in range(60):
        if "match begins" not in pg.inner_text("body"):
            break
        pg.wait_for_timeout(1000)
    pg.wait_for_timeout(4000)
    model = pg.evaluate("(()=>{const r=performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/"+FID+"[^/]*\\.glb/.test(n));return r})()")
    logs.append("[probe] model fetched: " + repr(model))
    logs.append("[probe] renderer " + pg.evaluate("(()=>{const gl=document.createElement('canvas').getContext('webgl2');const e=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(e.UNMASKED_RENDERER_WEBGL)})()"))
    cx, cy = W // 2, H // 2
    pg.get_by_text("Remove all targets", exact=False).first.click(timeout=5000); pg.wait_for_timeout(800)
    # 2026-12-17: walk off the base fountain first (its blue glow hides the fighter at the practice spawn)
    for _ in range(int(os.environ.get("CMP_WALK", "0"))):
        pg.mouse.click(cx + 650, cy + 40, button="right"); pg.wait_for_timeout(2200)
    pg.mouse.move(cx, cy - 300); pg.keyboard.press("s"); pg.wait_for_timeout(2500)
    shot("idle_0"); pg.wait_for_timeout(700); shot("idle_1")
    # run: a long right-click move across the screen, frames mid-stride
    pg.mouse.click(cx + 600, cy + 250, button="right"); pg.wait_for_timeout(450)
    for i in range(4):
        shot(f"run_{i}"); pg.wait_for_timeout(110)
    pg.wait_for_timeout(1200); pg.keyboard.press("s"); pg.wait_for_timeout(800)
    # attack: place a training target next to the fighter, right-click it, burst
    pg.get_by_text("Place a training target", exact=False).first.click(timeout=5000); pg.wait_for_timeout(600)
    pg.mouse.click(cx + 160, cy - 40); pg.wait_for_timeout(1200)
    pg.mouse.click(cx + 160, cy - 60, button="right"); pg.wait_for_timeout(300)
    for i in range(8):
        shot(f"attack_{i}"); pg.wait_for_timeout(160)
    # casts (2026-12-16, Lisvel / Dunsom): aim at the target side, cast, two frames each
    if os.environ.get("CMP_CASTS", "0") == "1":
        pg.keyboard.press("s"); pg.wait_for_timeout(1500)
        for _ in range(6):   # unlock every ability incl. the ult
            pg.get_by_text("Level up", exact=False).first.dispatch_event("click"); pg.wait_for_timeout(250)
        try:
            pg.get_by_text("No cooldowns", exact=False).first.dispatch_event("click")
        except Exception:
            pass
        for k in ("q", "w", "e", "r"):
            pg.mouse.move(cx + 160, cy - 60); pg.keyboard.press(k)
            pg.wait_for_timeout(150); shot(f"cast_{k}_0"); pg.wait_for_timeout(250); shot(f"cast_{k}_1")
            pg.wait_for_timeout(2500)
    logs.append("[probe] all glb fetched: " + repr(pg.evaluate("(()=>performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/\\.glb/.test(n)).map(n=>n.split('/').pop()))()")))
    (OUT / f"cmp_{FID}_{WHICH}{TAG}_console.txt").write_text("\n".join(logs), encoding="utf-8")
    b.close()
print("done", FID, WHICH)
