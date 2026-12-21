"""Owner hand / limb check (2026-12-18): every clip at its key moment, seen front / side / back at the game camera's
52 deg pitch (close distance) plus both hands close up, in the viewer (Edge, same light for every cell).
usage: python -I closeups_all.py <fid> <glb rel to the fighters_B folder> <clip:t,clip:t,...> [tag]
-> shots/<fid>_owner_check<tag>_<n>.jpg (rows = clip moments, cols = front | side | back | right hand | left hand)"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
B = "http://localhost:8765/pipeline/art/vale_meshy_fighters_B/viewer.html"
OUT = Path(__file__).resolve().parent.parent / "shots"
fid, glb, spec = sys.argv[1], sys.argv[2], sys.argv[3]
tag = sys.argv[4] if len(sys.argv) > 4 else ""
moments = [(c.split(":")[0], c.split(":")[1]) for c in spec.split(",")]
COLS = [("front", "cam=body&pitch=52&yaw=0&d=5.4&ty=1.0"), ("side", "cam=body&pitch=52&yaw=90&d=5.4&ty=1.0"),
        ("back", "cam=body&pitch=52&yaw=180&d=5.4&ty=1.0"), ("hand R", "cam=handR&yaw=-75&pitch=25&d=0.75"), ("hand L", "cam=handL&yaw=75&pitch=25&d=0.75")]
TW, TH = 300, 340
PER = 6   # rows per sheet
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist", "--window-position=0,0"])
    pg = b.new_context(viewport={"width": 600, "height": 680}).new_page()
    for si in range(0, len(moments), PER):
        rows = moments[si:si + PER]
        sheet = Image.new("RGB", (TW * len(COLS), TH * len(rows)), (30, 30, 34)); d = ImageDraw.Draw(sheet)
        for r, (clip, t) in enumerate(rows):
            for c, (lab, q) in enumerate(COLS):
                pg.goto(f"{B}?file={glb}&clip={clip}&t={t}&{q}")
                pg.wait_for_function("document.title==='ready'", timeout=60000)
                tmp = OUT / "_tmp_close.png"; pg.screenshot(path=str(tmp))
                sheet.paste(Image.open(tmp).resize((TW, TH)), (c * TW, r * TH))
                d.text((c * TW + 5, r * TH + 5), f"{clip} t={t}  {lab}", fill=(255, 255, 0))
        dst = OUT / f"{fid}_owner_check{tag}_{si // PER}.jpg"; sheet.save(dst, quality=88); print(dst)
    b.close()
(OUT / "_tmp_close.png").unlink(missing_ok=True)
