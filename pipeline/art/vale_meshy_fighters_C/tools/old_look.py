"""old models in the viewer: front + back + attack (reference for prop placement). usage: python -I old_look.py fid..."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_meshy_fighters_C/viewer.html"
OUT = Path(__file__).resolve().parent.parent / "shots" / "_old"
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, args=["--ignore-gpu-blocklist", "--window-position=0,0"])
    pg = b.new_context(viewport={"width": 500, "height": 700}).new_page()
    for fid in sys.argv[1:]:
        for v, q in {"front": "clip=idle&t=0.3&cam=full&yaw=0", "back": "clip=idle&t=0.3&cam=full&yaw=180",
                     "atk": "clip=attack1&t=0.40&cam=full&yaw=60", "side": "clip=idle&t=0.3&cam=full&yaw=90"}.items():
            pg.goto(f"{B}?file=build/_old/{fid}.glb&{q}")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            pg.screenshot(path=str(OUT / f"{fid}_{v}.png"))
    b.close()
print("ok")
