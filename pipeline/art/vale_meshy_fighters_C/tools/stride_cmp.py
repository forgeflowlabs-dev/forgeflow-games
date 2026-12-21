"""run/walk stride of any GLBs in Edge. usage: REF=3.45 python -I tools/stride_cmp.py tag=glb ..."""
import json, os, sys
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_C/stride_check.html"; REF = os.environ.get("REF", "3.35")
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    for arg in sys.argv[1:]:
        tag, f = arg.split("=", 1)
        pg.goto(f"{B}?file={f}&clip=run&ref={REF}&speed={REF}"); pg.wait_for_function("document.title==='ready'", timeout=90000)
        o = pg.evaluate("window.__out"); print(tag, o.get("naturalGroundSpeed_mps"), o.get("playbackRateAtMoveSpeed"), o.get("slidePerStep_cm_withGameRef"))
    b.close()
