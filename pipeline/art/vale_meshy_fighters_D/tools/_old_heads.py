import json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    for f in ("old/tunlan.glb", "old/rishal.glb"):
        pg.goto(f"http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_D/viewer.html?file={f}&clip=idle&t=0")
        pg.wait_for_function("document.title==='ready'", timeout=60000)
        o = pg.evaluate("window.__out"); print(f, o["sockets"]["head"], o["sockets"]["hand.R"], o["bbox"], o["headTop"])
    b.close()
