"""Viewer grid: one GLB, several (clip, t, yaw, pitch, cam, d) views -> one PNG. 2026-12-17 (weapon orientation checks).
usage: python -I view_grid.py <glb> <out.png> "clip:t:yaw:pitch:cam:d" ..."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
glb, out, views = sys.argv[1], sys.argv[2], sys.argv[3:]
W, H = 360, 420
panel = Image.new("RGB", (W * len(views), H)); d = ImageDraw.Draw(panel)
tmp = Path(out).with_suffix(".tmp.png")
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": W, "height": H}).new_page()
    for i, v in enumerate(views):
        clip, t, yaw, pitch, cam, dd = v.split(":")
        q = f"file={glb}&clip={clip}&t={t}&yaw={yaw}&cam={cam}&d={dd}" + (f"&pitch={pitch}" if pitch != "-" else "")
        pg.goto(f"{B}?{q}"); pg.wait_for_function("document.title==='ready'", timeout=90000)
        pg.screenshot(path=str(tmp)); panel.paste(Image.open(tmp).convert("RGB"), (i * W, 0))
        d.text((i * W + 6, 24), v, fill=(255, 230, 120))
    b.close()
tmp.unlink(missing_ok=True); panel.save(out); print(out)
