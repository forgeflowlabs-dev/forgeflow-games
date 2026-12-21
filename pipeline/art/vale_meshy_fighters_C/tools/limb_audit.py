"""fighters_C (2026-12-18) owner check: every hand, limb and prop in every clip, front + side + back.
For each clip x time: full body at a game-like elevation (pitch 40, close) from front / side / back, plus the
gripping hand from front / side / back. Edge (msedge), viewer.html (same light for every model).
usage: python -I limb_audit.py <fid> <glb rel to site root of viewer> [tag]
 -> shots/limbs_<fid><tag>/<clip>_<t>_<view>.png + shots/limbs_<fid><tag>_<clip>.jpg (one row per time) + _sockets.json"""
import json, os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

B = "http://localhost:8765/pipeline/art/vale_meshy_fighters_C/viewer.html"
ROOT = Path(__file__).resolve().parent.parent
fid, glb = sys.argv[1], sys.argv[2]
TAG = sys.argv[3] if len(sys.argv) > 3 else ""
OUT = ROOT / "shots" / f"limbs_{fid}{TAG}"; OUT.mkdir(parents=True, exist_ok=True)
HAND = os.environ.get("HAND", "handR")
CLIPS = [("idle", (0.3,)), ("run", (0.25, 0.75)), ("attack1", (0.2, 0.4, 0.7)), ("attack2", (0.4,)),
         ("cast_a1", (0.4,)), ("cast_a2", (0.6,)), ("cast_a3", (0.45,)), ("cast_ult", (0.2, 0.4, 0.8)),
         ("death", (0.5, 0.98))] + [(c, (0.5,)) for c in os.environ.get("EXTRA", "").split(",") if c]
VIEWS = [("F", "cam=full&pitch=30&d=4.2&yaw=0"), ("S", "cam=full&pitch=30&d=4.2&yaw=90"), ("B", "cam=full&pitch=30&d=4.2&yaw=180"),
         ("hF", f"cam={HAND}&d=0.7&yaw=0"), ("hS", f"cam={HAND}&d=0.7&yaw={-90 if HAND == 'handR' else 90}"), ("hB", f"cam={HAND}&d=0.7&yaw=180")]
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, channel="msedge", args=["--ignore-gpu-blocklist", "--window-position=0,0"])
    pg = b.new_context(viewport={"width": 520, "height": 600}).new_page()
    for clip, ts in CLIPS:
        rows = []
        for t in ts:
            row = []
            for vn, q in VIEWS:
                pg.goto(f"{B}?file={glb}&clip={clip}&t={t}&{q}")
                pg.wait_for_function("document.title==='ready'", timeout=60000)
                fn = OUT / f"{clip}_{t}_{vn}.png"; pg.screenshot(path=str(fn)); row.append(fn)
                if vn == "F":
                    o = pg.evaluate("window.__out"); res[f"{clip}@{t}"] = {"sockets": o.get("sockets"), "bbox": o.get("bbox"),
                                                                         "handToProp_R_m": o.get("handToProp_R_m"), "handToProp_L_m": o.get("handToProp_L_m"),
                                                                         "has_clip": "time" in o}
            rows.append((t, row))
        W, H = 520 // 2, 600 // 2
        sheet = Image.new("RGB", (W * len(VIEWS), H * len(rows) + 18 * len(rows)), (20, 20, 20)); d = ImageDraw.Draw(sheet)
        for r, (t, row) in enumerate(rows):
            y = r * (H + 18)
            d.text((4, y + 2), f"{fid} {clip} t={t}   F S B | hand F S B", fill=(255, 255, 0))
            for c, fn in enumerate(row):
                sheet.paste(Image.open(fn).convert("RGB").resize((W, H)), (c * W, y + 18))
        sheet.save(ROOT / "shots" / f"limbs_{fid}{TAG}_{clip}.jpg", quality=85)
    b.close()
json.dump(res, open(ROOT / "shots" / f"limbs_{fid}{TAG}_sockets.json", "w"), indent=1)
print("done", len(res), [k for k, v in res.items() if not v["has_clip"]])
