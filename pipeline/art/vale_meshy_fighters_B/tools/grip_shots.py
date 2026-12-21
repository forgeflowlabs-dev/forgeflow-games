"""hand close-ups after the grip fix: idle / run / attack1, two angles each, plus the viewer's measurements"""
import json, sys
from playwright.sync_api import sync_playwright
BASE = "http://127.0.0.1:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
OUT = r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_pilot_2026-12\shots"
fighters = sys.argv[1:] or ["ardit", "vashil", "marund"]
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=d3d11", "--force_high_performance_gpu"])
    pg = b.new_page(viewport={"width": 900, "height": 900})
    for f in fighters:
        for clip, t in (("idle", 0.5), ("run", 0.3), ("attack1", 0.45)):
            for yaw in (-50, -115):
                pg.goto(f"{BASE}?f={f}&clip={clip}&t={t}&cam=handR&yaw={yaw}&d=0.7")
                pg.wait_for_function("document.title==='ready'", timeout=60000)
                path = f"{OUT}\\grip_after_{f}_{clip}_y{yaw}.jpg"
                pg.screenshot(path=path, type="jpeg", quality=85)
                o = pg.evaluate("window.__out")
                res[f"{f}/{clip}/y{yaw}"] = {k: o.get(k) for k in ("handToProp_R_m", "sockets") if k in o}
            pg.goto(f"{BASE}?f={f}&clip={clip}&t={t}&cam=full&yaw=25")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            pg.screenshot(path=f"{OUT}\\grip_after_{f}_{clip}_full.jpg", type="jpeg", quality=85)
    b.close()
json.dump(res, open(OUT + "\\grip_after_viewer_out.json", "w"), indent=1)
print("ok", len(res))
