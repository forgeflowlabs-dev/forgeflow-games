"""quick look: one GLB, clip:t list, 4 yaws, cam full or at:<node>. usage: python -I tools/clip_shots.py <glb> <out.jpg> <cam> <d> clip:t [clip:t ...]"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
f, out, cam, d = sys.argv[1:5]; items = [x.split(":") for x in sys.argv[5:]]
TW, TH = 240, 270; sh = Image.new("RGB", (TW * 4, TH * len(items))); dr = ImageDraw.Draw(sh)
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, channel="msedge", args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 480, "height": 540}).new_page()
    for r, (clip, t) in enumerate(items):
        for c, yaw in enumerate((0, 90, 180, 270)):
            pg.goto(f"http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_A/viewer.html?file={f}&clip={clip}&t={t}&cam={cam}&yaw={yaw}&pitch=20&d={d}")
            pg.wait_for_function("document.title==='ready'", timeout=90000)
            pth = Path(out).with_suffix(".tmp.png"); pg.screenshot(path=str(pth))
            sh.paste(Image.open(pth).convert("RGB").resize((TW, TH)), (c * TW, r * TH)); dr.text((c * TW + 4, r * TH + 14), f"{clip} {t} y{yaw}", fill=(255, 255, 0))
    b.close()
sh.save(out, quality=88); print(out)
