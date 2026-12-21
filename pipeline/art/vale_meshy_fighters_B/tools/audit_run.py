import json, sys
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_B/model_audit.html?file="
out = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    for f in sys.argv[1:]:
        pg.goto(B + f); pg.wait_for_function("document.title==='ready'", timeout=120000); out[f] = pg.evaluate("window.__out")
    b.close()
print(json.dumps(out, indent=1))
