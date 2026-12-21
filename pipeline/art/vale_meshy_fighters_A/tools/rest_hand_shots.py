"""rest-pose right/left hand close-ups of a GLB (no clip needed). usage: python -I tools/rest_hand_shots.py <glb rel> <out.jpg> [cam=handR] [d=0.6]"""
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
f, out = sys.argv[1], sys.argv[2]; cam = sys.argv[3] if len(sys.argv) > 3 else "at:mixamorigRightHand"; d = sys.argv[4] if len(sys.argv) > 4 else "0.6"
ims = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, channel="msedge", args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 480, "height": 540}).new_page()
    for yaw in (0, 90, 180, 270):
        for pitch in (52, 0):
            pg.goto(f"http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_A/viewer.html?file={f}&clip=__none&t=0&cam={cam}&yaw={yaw}&pitch={pitch}&d={d}")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            pth = Path(out).with_suffix(f".{yaw}_{pitch}.png"); pg.screenshot(path=str(pth)); ims.append(Image.open(pth).convert("RGB").resize((240, 270)))
    b.close()
sh = Image.new("RGB", (240 * 4, 270 * 2))
for i, im in enumerate(ims): sh.paste(im, ((i // 2) * 240, (i % 2) * 270))
sh.save(out, quality=88); print(out)
