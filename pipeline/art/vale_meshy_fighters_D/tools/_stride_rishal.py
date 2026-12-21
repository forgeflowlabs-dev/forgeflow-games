"""2026-12-18 Rishal: run stride at the game's scale. stride_check.html measures in model units; Rishal is drawn at
art.scale 1.12, so ref / speed are given /1.12 (3.55 -> 3.17) and the slide is reported x1.12 (game cm)."""
import json, sys
from playwright.sync_api import sync_playwright
f = sys.argv[1]; K = 1.12; ref = 3.55 / K
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page(); res = {}
    for clip in ("run", "walk"):
        pg.goto(f"http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_D/stride_check.html?file={f}&clip={clip}&ref={ref:.4f}&speed={ref:.4f}")
        pg.wait_for_function("document.title==='ready'", timeout=90000)
        o = pg.evaluate("window.__out")
        sl = o.get("slidePerStep_cm_withGameRef")
        res[clip] = {"natural_ground_speed_game_mps": round(o["naturalGroundSpeed_mps"] * K, 3) if o.get("naturalGroundSpeed_mps") else None,
                     "refGameUses_game": round(o["refGameUses"] * K, 3) if o.get("refGameUses") else None,
                     "slide_per_step_game_cm": [round(x * K, 2) for x in sl] if isinstance(sl, list) else sl,
                     "raw": {k: o.get(k) for k in ("naturalGroundSpeed_mps", "refGameUses", "playbackRateAtMoveSpeed", "slidePerStep_cm_withGameRef", "duration")}}
    b.close()
print(json.dumps(res, indent=1))
