import json, sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    pg.goto("http://127.0.0.1:8765/pipeline/art/vale_meshy_pilot_2026-12/bone_probe.html?file=" + sys.argv[1] + "&clips=" + (sys.argv[2] if len(sys.argv) > 2 else "idle,run"))
    pg.wait_for_function("document.title==='ready'", timeout=120000); print(json.dumps(pg.evaluate("window.__out"), indent=1)); b.close()
