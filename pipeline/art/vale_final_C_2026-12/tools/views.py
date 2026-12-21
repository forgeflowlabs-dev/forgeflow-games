"""Turnaround renders of a GLB in Edge (viewer.html copy), plain background, no grid.
usage: python -I views.py <out.png> <glb rel to folder> [clipsfrom glb] [clip] [t]  -> one sheet: front | 3/4 | side | back
(also returns __out json to stdout). Edge (channel msedge), as the coordinator requires."""
import json, sys, os
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
B = "http://localhost:8765/pipeline/art/vale_final_C_2026-12/viewer.html"
out, glb = sys.argv[1], sys.argv[2]
clips = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != "-" else ""
clip = sys.argv[4] if len(sys.argv) > 4 else "idle"
t = sys.argv[5] if len(sys.argv) > 5 else "0.3"
YAWS = [0, 35, 90, 180]
W, H = 600, 900
tiles = []; info = None
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": W, "height": H}).new_page()
    for y in YAWS:
        u = f"{B}?file={glb}&clip={clip}&t={t}&cam=full&d=4.2&ty=1.0&yaw={y}&bg=8a8f96&grid=0&info=0"
        if clips: u += f"&clipsfrom={clips}"
        pg.goto(u); pg.wait_for_function("document.title==='ready'", timeout=90000)
        info = pg.evaluate("window.__out")
        tmp = P / "shots" / "_v_tmp.png"; pg.screenshot(path=str(tmp)); tiles.append(Image.open(tmp).convert("RGB"))
    b.close()
S = Image.new("RGB", (W * len(tiles), H))
for i, im in enumerate(tiles): S.paste(im, (i * W, 0))
S.save(out); (P / "shots" / "_v_tmp.png").unlink(missing_ok=True)
print(json.dumps({"out": out, "bbox": info.get("bbox"), "headTop": info.get("headTop"), "clips": len(info.get("clips", []))}))
