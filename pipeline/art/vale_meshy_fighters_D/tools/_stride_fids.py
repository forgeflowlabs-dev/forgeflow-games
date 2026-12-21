"""2026-12-17: run / walk ground speed and foot slide per step for any GLBs (stride_check.html), ref = the catalog runRefSpeed"""
import json, sys
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_D/stride_check.html"
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    for arg in sys.argv[1:]:
        tag, f = arg.split("=", 1)
        for clip in ("run", "walk"):
            pg.goto(f"{B}?file={f}&clip={clip}&ref=3.35&speed=3.35"); pg.wait_for_function("document.title==='ready'", timeout=90000)
            o = pg.evaluate("window.__out")
            res[f"{tag}/{clip}"] = {k: o.get(k) for k in ("naturalGroundSpeed_mps", "catalogRef", "refGameUses", "playbackRateAtMoveSpeed", "slidePerStep_cm_withGameRef", "cyclePeriodInGame_s", "duration")}
    b.close()
print(json.dumps(res, indent=1))
