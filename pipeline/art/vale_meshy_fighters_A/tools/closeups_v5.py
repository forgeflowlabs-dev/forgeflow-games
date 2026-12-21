"""Ardit / Lisvel old | new close-ups in the pilot viewer (viewer.html, same light for both). 2026-12-17.
usage: python -I closeups_v5.py <fid> <new glb rel path> -> shots/v5_close_<fid>_<view>_<old|new>.png + viewer_out json"""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_meshy_fighters_A/viewer.html"
OUT = Path(__file__).resolve().parent.parent / "shots"
fid, new = sys.argv[1], sys.argv[2]
hand = "handR"   # fighters_A: Burdam, Ervet, Hesmi all lead with the right hand
FILES = {"old": f"build/_old/{fid}.glb", "new": new}
VIEWS = {"full_idle": "clip=idle&t=0.3&cam=full&yaw=25", "full_back": "clip=idle&t=0.3&cam=full&yaw=200",
         "hand_idle": f"clip=idle&t=0.3&cam={hand}&yaw=-60&d=0.9", "face": "clip=idle&t=0.3&cam=face&yaw=15",
         "full_strike": "clip=attack1&t=0.40&cam=full&yaw=25", "full_run": "clip=run&t=0.25&cam=full&yaw=60",
         "full_castult": "clip=cast_ult&t=0.40&cam=full&yaw=25", "full_death": "clip=death&t=0.95&cam=full&yaw=60"}
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, channel="msedge", args=["--ignore-gpu-blocklist", "--window-position=0,0"])   # fighters_A: Edge, not the bundled Chromium
    pg = b.new_context(viewport={"width": 900, "height": 1000}).new_page()
    for which, f in FILES.items():
        for v, q in VIEWS.items():
            pg.goto(f"{B}?file={f}&{q}")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            pg.screenshot(path=str(OUT / f"v5_close_{fid}_{v}_{which}.png"))
            res[f"{which}:{v}"] = pg.evaluate("window.__out")
    b.close()
json.dump(res, open(OUT / f"v5_close_{fid}_viewer_out.json", "w"), indent=1)
print("done", len(res))
