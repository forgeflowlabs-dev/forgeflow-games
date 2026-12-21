"""fighters_A (2026-12-18) owner hand / limb audit renders: every hand and the whole body, front / left / back / right,
at the game camera pitch (52 deg), for idle, run, every attack and spell clip and death, in Edge (viewer.html).
usage: python -I tools/hands_audit.py <fid> <glb rel path> [tag]
-> shots/hands_<fid><tag>/<clip>_<t>_<cam>_<yaw>.png  and one sheet per clip shots/hands_<fid><tag>_<clip>.jpg
   (rows = frames; columns = full body yaw 0/90/180/270 | right hand 0/90/180/270 | left hand 0/90/180/270)"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_A/viewer.html"
P = Path(__file__).resolve().parent.parent
fid, glb = sys.argv[1], sys.argv[2]
tag = sys.argv[3] if len(sys.argv) > 3 else ""
OUT = P / "shots" / f"hands_{fid}{tag}"; OUT.mkdir(parents=True, exist_ok=True)
CLIPS = {"idle": [0.3], "run": [0.1, 0.35, 0.6, 0.85],
         "attack1": [0.2, 0.4, 0.7], "attack2": [0.2, 0.4, 0.7], "cast_a1": [0.2, 0.4, 0.7], "cast_a2": [0.2, 0.4, 0.7],
         "cast_a3": [0.2, 0.4, 0.7], "cast_ult": [0.2, 0.4, 0.7], "dash": [0.2, 0.5, 0.8], "death": [0.3, 0.7, 0.98]}
YAWS = [0, 90, 180, 270]
CAMS = [("full", "d=4.2"), ("handR", "d=0.75"), ("handL", "d=0.75")]
res = {}
TW, TH = 240, 270
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, channel="msedge", args=["--ignore-gpu-blocklist", "--window-position=0,0"])
    pg = b.new_context(viewport={"width": 480, "height": 540}).new_page()
    for clip, ts in CLIPS.items():
        sheet = Image.new("RGB", (TW * 12, TH * len(ts)), (20, 20, 20)); dr = ImageDraw.Draw(sheet)
        for r, t in enumerate(ts):
            c = 0
            for cam, extra in CAMS:
                for y in YAWS:
                    fn = OUT / f"{clip}_{t}_{cam}_{y}.png"
                    camq = "hips" if (cam == "full" and clip == "death" and t > 0.5) else cam
                    pg.goto(f"{B}?file={glb}&clip={clip}&t={t}&cam={camq}&yaw={y}&pitch=52&{extra}")
                    pg.wait_for_function("document.title==='ready'", timeout=60000)
                    pg.screenshot(path=str(fn))
                    if c == 0:
                        res[f"{clip}@{t}"] = pg.evaluate("window.__out")
                    sheet.paste(Image.open(fn).convert("RGB").resize((TW, TH)), (c * TW, r * TH))
                    dr.text((c * TW + 4, r * TH + 14), f"{clip} t{t} {cam} y{y}", fill=(255, 255, 0))
                    c += 1
        sheet.save(P / "shots" / f"hands_{fid}{tag}_{clip}.jpg", quality=88)
        print("sheet", clip, flush=True)
    b.close()
json.dump(res, open(OUT / "viewer_out.json", "w"), indent=1)
print("done", len(res))
