"""fighters_A copy of the pilot _stride_fids.py: run / walk ground speed and foot slide per step (stride_check.html),
ref = the fighter's catalog runRefSpeed.  usage: python tools/stride_fa.py <fid> <glb path relative to this folder> [ref]"""
import json, sys
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_A/stride_check.html"
fid, f = sys.argv[1], sys.argv[2]
ref = sys.argv[3] if len(sys.argv) > 3 else {"burdam": "3.45", "ervet": "3.45", "hesmi": "3.35"}[fid]
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    for clip in ("run", "walk"):
        pg.goto(f"{B}?file={f}&clip={clip}&ref={ref}&speed={ref}"); pg.wait_for_function("document.title==='ready'", timeout=90000)
        o = pg.evaluate("window.__out")
        res[clip] = {k: o.get(k) for k in ("naturalGroundSpeed_mps", "catalogRef", "refGameUses", "playbackRateAtMoveSpeed",
                                           "slidePerStep_cm_withGameRef", "cyclePeriodInGame_s", "duration")}
    b.close()
print(json.dumps(res, indent=1))
