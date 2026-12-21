"""Contact sheet of clip frames from viewer.html (headless Chromium), rows = (label, glb), columns = clip x t x yaw.
usage: python -I tools/clip_sheet.py out_tag "label=glb;label=glb" "clip:t,t,t;clip:t" [yaws=0,90] [pitch=52|none] [S=260]"""
import sys
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_D/viewer.html"
OUT = r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_fighters_D\shots"
tag = sys.argv[1]
rows = [r.split("=", 1) for r in sys.argv[2].split(";")]
cols = []
opts = dict(a.split("=", 1) for a in sys.argv[4:])
yaws = [float(y) for y in opts.get("yaws", "0").split(",")]
pitch = opts.get("pitch", "none")
S = int(opts.get("S", "260"))
for c in sys.argv[3].split(";"):
    clip, ts = c.split(":")
    for y in yaws:
        for t in ts.split(","):
            cols.append((clip, float(t), y))
sheet = Image.new("RGB", (S * len(cols), S * len(rows) + 4), (30, 30, 34))
d = ImageDraw.Draw(sheet)
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", args=["--use-angle=d3d11", "--force_high_performance_gpu"])
    pg = b.new_page(viewport={"width": 600, "height": 600})
    for ri, (lab, file) in enumerate(rows):
        for ci, (clip, t, y) in enumerate(cols):
            url = f"{BASE}?file={file}&clip={clip}&t={t}&cam=full&yaw={y}" + ("" if pitch == "none" else f"&pitch={pitch}")
            pg.goto(url)
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            tmp = f"{OUT}\\_tmp_sheet.png"
            pg.screenshot(path=tmp)
            im = Image.open(tmp).convert("RGB").crop((60, 60, 540, 540)).resize((S, S))
            sheet.paste(im, (ci * S, 4 + ri * S))
            d.text((ci * S + 4, 6 + ri * S), f"{lab} {clip} t{t} y{int(y)}", fill=(255, 255, 255))
    b.close()
out = f"{OUT}\\{tag}.jpg"
sheet.save(out, quality=88)
print("ok", out)
