"""Owner limb/hand inspection sheet (2026-12-18, fighters_D).
One row per (clip, t): front / side / back full body at the game-camera pitch, then right-hand and left-hand close-ups.
usage: python -I tools/limb_sheet.py <tag> <glb rel path> "clip:t,t;clip:t" [pitch=40] [S=240]
-> shots/limbs_<tag>.jpg"""
import sys
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_D/viewer.html"
OUT = r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_fighters_D\shots"
tag, glb = sys.argv[1], sys.argv[2]
opts = dict(a.split("=", 1) for a in sys.argv[4:])
pitch = opts.get("pitch", "40"); S = int(opts.get("S", "240"))
rows = []
for c in sys.argv[3].split(";"):
    clip, ts = c.split(":")
    for t in ts.split(","):
        rows.append((clip, float(t)))
VIEWS = [("front", f"cam=full&yaw=0&pitch={pitch}", (110, 60, 490, 540)),
         ("side", f"cam=full&yaw=90&pitch={pitch}", (110, 60, 490, 540)),
         ("back", f"cam=full&yaw=180&pitch={pitch}", (110, 60, 490, 540)),
         ("handR", "cam=handR&yaw=-70&d=0.9", (0, 0, 600, 600)),
         ("handR-in", "cam=handR&yaw=110&d=0.9", (0, 0, 600, 600)),
         ("handL", "cam=handL&yaw=70&d=0.9", (0, 0, 600, 600))]
sheet = Image.new("RGB", (S * len(VIEWS), S * len(rows)), (30, 30, 34))
d = ImageDraw.Draw(sheet)
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", args=["--use-angle=d3d11", "--force_high_performance_gpu"])
    pg = b.new_page(viewport={"width": 600, "height": 600})
    for ri, (clip, t) in enumerate(rows):
        for ci, (lab, q, box) in enumerate(VIEWS):
            pg.goto(f"{BASE}?file={glb}&clip={clip}&t={t}&{q}")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            tmp = f"{OUT}\\_tmp_limb.png"
            pg.screenshot(path=tmp)
            im = Image.open(tmp).convert("RGB").crop(box).resize((S if box[2] - box[0] == 600 else int(S * 380 / 480), S))
            sheet.paste(im, (ci * S + (S - im.width) // 2, ri * S))
            d.text((ci * S + 4, ri * S + 4), f"{clip} t{t} {lab}", fill=(255, 255, 0))
    b.close()
out = f"{OUT}\\limbs_{tag}.jpg"
sheet.save(out, quality=86)
print("ok", out, sheet.size)
