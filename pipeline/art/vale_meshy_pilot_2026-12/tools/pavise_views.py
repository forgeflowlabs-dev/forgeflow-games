"""Close views of Ardit's pavise (2026-12-17 back-face round): back, edge-on and game-angle-from-behind, idle and attack.
usage: python -I pavise_views.py <label=glb> ... -> shots/pav_<labels>.png (rows = files)"""
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
OUT = Path(__file__).resolve().parent.parent / "shots"
files = [a.split("=", 1) for a in sys.argv[1:]]
V = [("back", "clip=idle&t=0.3&cam=handL&d=2.6&yaw=180"), ("back-out", "clip=idle&t=0.3&cam=handL&d=2.6&yaw=230"),
     ("edge", "clip=idle&t=0.3&cam=handL&d=2.6&yaw=270"), ("game-behind", "clip=idle&t=0.3&cam=full&pitch=52&yaw=180&d=6"),
     ("game-behind-L", "clip=idle&t=0.3&cam=full&pitch=52&yaw=230&d=6"), ("atk-behind", "clip=attack1&t=0.42&cam=full&pitch=52&yaw=180&d=6"),
     ("atk-behind-R", "clip=attack1&t=0.42&cam=full&pitch=52&yaw=140&d=6")]
W, H = 300, 340
panel = Image.new("RGB", (W * len(V), H * len(files)))
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False)
    pg = b.new_page(viewport={"width": 420, "height": 460})
    for r, (lab, f) in enumerate(files):
        for c, (n, q) in enumerate(V):
            pg.goto(f"{B}?file={f}&{q}"); pg.wait_for_function("document.title==='ready'", timeout=60000)
            pg.screenshot(path=str(OUT / "_pv.png"))
            panel.paste(Image.open(OUT / "_pv.png").convert("RGB").crop((60, 60, 360, 400)), (c * W, r * H))
    b.close()
(OUT / "_pv.png").unlink(missing_ok=True)
o = OUT / f"pav_{'_'.join(l for l, _ in files)}.png"; panel.save(o); print(o, [n for n, _ in V])
