"""Game-angle shots in the pilot viewer (pitch 52 deg like the game camera, far distance, small viewport) for old | new,
used while the local game copy renders dark (2026-12-17). Not an in-game check.
usage: python -I gamecam_v5.py <fid> <new glb> -> shots/v5_gamecam_<fid>_<state>_<old|new>.png"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_meshy_fighters_A/viewer.html"
OUT = Path(__file__).resolve().parent.parent / "shots"
fid, new = sys.argv[1], sys.argv[2]
FILES = {"old": f"build/_old/{fid}.glb", "new": new}
ST = {"idle": "clip=idle&t=0.3", "run": "clip=run&t=0.25", "attack": "clip=attack1&t=0.40"}
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, channel="msedge", args=["--ignore-gpu-blocklist"])   # fighters_A: Edge
    pg = b.new_context(viewport={"width": 480, "height": 360}).new_page()
    for w, f in FILES.items():
        for s, q in ST.items():
            pg.goto(f"{B}?file={f}&{q}&cam=full&pitch=52&yaw=0&d=9")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            pg.screenshot(path=str(OUT / f"v5_gamecam_{fid}_{s}_{w}.png"))
    b.close()
print("ok")
