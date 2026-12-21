"""Dunsom old | A | B close-ups in the pilot viewer (viewer.html, same light for all three). 2026-12-17.
usage: python -I closeups_abc.py  -> shots/abc_close_<view>_<which>.png"""
from pathlib import Path
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
OUT = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_pilot_2026-12\shots")
FILES = {"old": "build/_old/dunsom.glb", "A": "build/_dunsom_v4a/dunsom_2k.glb", "B": "build/_dunsom_v4b/dunsom_2k.glb",
         "A4k": "build/_dunsom_v4a/dunsom_4k.glb", "B4k": "build/_dunsom_v4b/dunsom_4k.glb"}
VIEWS = {"full_idle": "clip=idle&t=0.3&cam=full&yaw=25", "full_back": "clip=idle&t=0.3&cam=full&yaw=200",
         "hand_idle": "clip=idle&t=0.3&cam=handR&yaw=-60&d=0.9", "face": "clip=idle&t=0.3&cam=face&yaw=15",
         "full_strike": "clip=attack1&t=0.40&cam=full&yaw=25", "full_run": "clip=run&t=0.25&cam=full&yaw=60",
         "full_castult": "clip=cast_ult&t=0.40&cam=full&yaw=25"}
import json
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, args=["--ignore-gpu-blocklist", "--window-position=0,0"])
    pg = b.new_context(viewport={"width": 900, "height": 1000}).new_page()
    for which, f in FILES.items():
        for v, q in VIEWS.items():
            if which.endswith("4k") and v not in ("face", "hand_idle"):
                continue
            pg.goto(f"{B}?file={f}&{q}")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            pg.screenshot(path=str(OUT / f"abc_close_{v}_{which}.png"))
            res[f"{which}:{v}"] = pg.evaluate("window.__out")
    b.close()
json.dump(res, open(OUT / "abc_close_viewer_out.json", "w"), indent=1)
print("done", len(res))
