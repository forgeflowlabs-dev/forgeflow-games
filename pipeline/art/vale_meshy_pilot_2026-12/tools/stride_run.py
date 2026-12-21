import json, sys
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:8765/pipeline/art/vale_meshy_pilot_2026-12/stride_check.html"
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    for f in sys.argv[1:]:
        for clip in ("run", "idle", "walk"):
            pg.goto(f"{B}?file=build/{f}/{f}.glb&clip={clip}&ref=3.35&speed=3.35"); pg.wait_for_function("document.title==='ready'", timeout=60000)
            res[f"{f}/{clip}"] = pg.evaluate("window.__out")
    b.close()
print(json.dumps(res, indent=1))
