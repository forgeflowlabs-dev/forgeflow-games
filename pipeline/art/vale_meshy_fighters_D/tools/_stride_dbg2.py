import json, sys
from playwright.sync_api import sync_playwright
f = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    pg.goto(f"http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_D/stride_check.html?file={f}&clip=run&ref=3.35&speed=3.35"); pg.wait_for_function("document.title==='ready'", timeout=90000)
    o = pg.evaluate("window.__out"); d = pg.evaluate("window.__dbg")
    print({k: o[k] for k in ("stanceSamples", "footZSpan_m", "loopGap_m", "naturalGroundSpeed_mps", "refGameUses", "slidePerStep_cm_withGameRef", "duration")})
    for j, tr in enumerate(d):
        print("foot", j, " ".join(f"{h:.3f}/{v:.1f}" for i, h, v in tr if h < 0.05))
    b.close()
