"""Edge renders of GLBs through this folder's viewer.html (vale_final_B, 2026-12-20).
usage: python -I render.py <jobs.json>   jobs = [{"out": abs png, "w": 800, "h": 1000, "q": "file=...&clip=idle&..."}]
Edge (channel msedge): Playwright's bundled Chromium renders lit surfaces black. Skips jobs whose output exists
unless FORCE=1. Prints the viewer's measurement block (bbox, sockets) per job as JSON lines."""
import json, os, sys
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_final_B_2026-12/viewer.html"
jobs = json.load(open(sys.argv[1], encoding="utf-8"))
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist", "--window-position=0,0"])
    ctx = {}
    for j in jobs:
        if os.path.exists(j["out"]) and os.environ.get("FORCE") != "1":
            continue
        key = (j.get("w", 800), j.get("h", 1000))
        if key not in ctx:
            ctx[key] = b.new_context(viewport={"width": key[0], "height": key[1]}).new_page()
        pg = ctx[key]
        pg.goto(f"{B}?{j['q']}")
        pg.wait_for_function("document.title==='ready'", timeout=120000)
        pg.evaluate("document.getElementById('info').style.display='none'")
        os.makedirs(os.path.dirname(j["out"]), exist_ok=True)
        pg.screenshot(path=j["out"], omit_background="bg=none" in j["q"])
        out = pg.evaluate("window.__out")
        print(json.dumps({"out": os.path.basename(j["out"]), "bbox": out.get("bbox"), "headTop": out.get("headTop"), "clip": out.get("clip"), "time": out.get("time")}))
    b.close()
