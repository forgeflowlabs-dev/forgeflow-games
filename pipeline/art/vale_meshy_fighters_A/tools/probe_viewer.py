"""print viewer.html's __out for a glb/clip/t. usage: python -I tools/probe_viewer.py <glb rel> [clip] [t]"""
import json, sys
from playwright.sync_api import sync_playwright
f = sys.argv[1]; clip = sys.argv[2] if len(sys.argv) > 2 else "idle"; t = sys.argv[3] if len(sys.argv) > 3 else "0.3"
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    pg.goto(f"http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_A/viewer.html?file={f}&clip={clip}&t={t}")
    pg.wait_for_function("document.title==='ready'", timeout=60000); print(json.dumps(pg.evaluate("window.__out")))
    b.close()
