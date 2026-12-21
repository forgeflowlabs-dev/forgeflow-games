"""2026-12-17: run / walk ground speed and foot slide per step for any GLBs (stride_check.html), ref = the catalog runRefSpeed"""
import json, sys
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_C/stride_check.html"
import os
REF = os.environ.get("REF", "3.35")
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    for arg in sys.argv[1:]:
        tag, f = arg.split("=", 1)
        for clip in ("run", "walk"):
            pg.goto(f"{B}?file={f}&clip={clip}&ref={REF}&speed={REF}"); pg.wait_for_function("document.title==='ready'", timeout=90000)
            o = pg.evaluate("window.__out")
            res[f"{tag}/{clip}"] = {k: o.get(k) for k in ("naturalGroundSpeed_mps", "catalogRef", "refGameUses", "playbackRateAtMoveSpeed", "slidePerStep_cm_withGameRef", "cyclePeriodInGame_s", "duration")}
    b.close()
print(json.dumps(res, indent=1))
