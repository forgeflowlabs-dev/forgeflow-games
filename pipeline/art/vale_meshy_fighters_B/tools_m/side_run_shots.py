"""Side-view run frames at the game camera elevation (52 deg), both sides, new vs old: one contact sheet.
usage: python -I tools/side_run_shots.py <fighter> [old_glb] [out_tag]"""
import sys
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
BASE = "http://127.0.0.1:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
OUT = r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_pilot_2026-12\shots"
f = sys.argv[1]
old = sys.argv[2] if len(sys.argv) > 2 else f"build/_old/{f}.glb"
tag = sys.argv[3] if len(sys.argv) > 3 else "side_run"
rows = [("new", f"build/{f}/{f}.glb"), ("old", old)]
ts = (0.0, 0.25, 0.5, 0.75)
yaws = (90, -90, 30)          # 90: his left side to camera (runs screen-left in game); -90: right side; 30: 3/4
S = 300
sheet = Image.new("RGB", (S * len(ts) * len(yaws), S * len(rows) + 20), (30, 30, 34))
d = ImageDraw.Draw(sheet)
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=d3d11", "--force_high_performance_gpu"])
    pg = b.new_page(viewport={"width": 600, "height": 600})
    for ri, (lab, file) in enumerate(rows):
        for yi, yaw in enumerate(yaws):
            for ti, t in enumerate(ts):
                pg.goto(f"{BASE}?file={file}&clip=run&t={t}&cam=full&yaw={yaw}&pitch=52")
                pg.wait_for_function("document.title==='ready'", timeout=60000)
                tmp = f"{OUT}\\_tmp_side.png"
                pg.screenshot(path=tmp)
                im = Image.open(tmp).convert("RGB").crop((110, 150, 490, 530)).resize((S, S))
                x = (yi * len(ts) + ti) * S
                sheet.paste(im, (x, 20 + ri * S))
                d.text((x + 4, 22 + ri * S), f"{lab} yaw{yaw} t{t}", fill=(255, 255, 255))
    b.close()
sheet.save(f"{OUT}\\{tag}_{f}.jpg", quality=88)
print("ok", f"{OUT}\\{tag}_{f}.jpg")
