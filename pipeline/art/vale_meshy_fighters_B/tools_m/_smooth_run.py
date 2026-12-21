import json, sys
from playwright.sync_api import sync_playwright
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    for f in sys.argv[1:]:
        pg.goto("http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_B/smooth_probe.html?hz=60&clips=idle,run,walk&file=" + f)
        pg.wait_for_function("document.title==='ready'", timeout=180000); res[f] = pg.evaluate("window.__out")
    b.close()
print(json.dumps(res, indent=1))
