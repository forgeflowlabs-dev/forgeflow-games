"""On-screen size OLD vs NEW at the game camera (pitch 52, fov 26, distance 31; render/camera.ts) in Edge
(2026-12-20, final_C). idle t=0.3 at yaws 0/90/180/270 (the game camera has a fixed yaw, the fighter turns); flat
background, silhouette = pixels that differ from it. Old live model x its live art.scale; new RC at scale 1.
Metrics: silhouette area (px^2, includes weapon/props as the player sees them) and body height in px (props included).
suggested scale = sqrt(old area / new area) (area match), cross-checked by the height ratio.
usage: python -I screen_size.py -> work/screen_size.json + shots/size_<fid>.png"""
import json, io
from pathlib import Path
import numpy as np, cv2
from PIL import Image
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
B = "http://localhost:8765/pipeline/art/vale_final_C_2026-12/viewer.html"
cat = json.load(open(P / "live/catalog.json", encoding="utf-8"))
art = {f["id"]: f["art"] for f in cat["fighters"] if f["id"] in ("kemdo", "nurrow", "odrum", "ulkro")}
VW = 1400; BG = (255, 0, 255)
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": VW, "height": VW}).new_page()
    for fid, a in art.items():
        r = {}; strip = []
        for tag, f, sc in (("old", f"live/glb/{fid}_base_live.glb", a.get("scale", 1)), ("new", f"../vale_meshy_fighters_C/build/_{fid}_v5a/{fid}_2k.glb", 1.0)):
            areas, hs, ws, bareas, bhs = [], [], [], [], []
            for yaw in (0, 90, 180, 270):
                for clip, t in (("idle", 0.3), ("run", 0.25)):
                    pg.goto(f"{B}?file={f}&clip={clip}&t={t}&cam=full&d=31&fov=26&pitch=52&yaw={yaw}&ty=0.9&bg=ff00ff&grid=0&info=0")
                    pg.wait_for_function("document.title==='ready'", timeout=90000)
                    im = np.asarray(Image.open(io.BytesIO(pg.screenshot())).convert("RGB")).astype(int)
                    m = (np.abs(im - np.array(BG)).sum(-1) > 40)
                    ys, xs = np.nonzero(m)
                    areas.append(m.sum() * sc * sc); hs.append((ys.max() - ys.min() + 1) * sc); ws.append((xs.max() - xs.min() + 1) * sc)
                    # BODY: morphological opening (9 px ellipse at this zoom ~ 13 cm) removes poles, shafts and darts, keeps the body mass
                    k = int(round(9 / sc)) | 1
                    mb = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
                    n, lab, st, _ = cv2.connectedComponentsWithStats(mb); big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])) if n > 1 else 0
                    mb = lab == big; yb, xb = np.nonzero(mb)
                    bareas.append(mb.sum() * sc * sc); bhs.append((yb.max() - yb.min() + 1) * sc)
                    if yaw == 0 and clip == "idle":
                        c = Image.fromarray(im.astype(np.uint8)).crop((VW // 2 - 160, VW // 2 - 200, VW // 2 + 160, VW // 2 + 120))
                        if sc != 1: c = c.resize((int(320 * sc), int(320 * sc))).crop((int(160 * sc) - 160, int(200 * sc) - 200, int(160 * sc) + 160, int(200 * sc) + 120))
                        strip.append(c)
            r[tag] = {"scale": sc, "area_px": round(float(np.mean(areas))), "height_px": round(float(np.mean(hs)), 1), "width_px": round(float(np.mean(ws)), 1),
                      "body_area_px": round(float(np.mean(bareas))), "body_height_px": round(float(np.mean(bhs)), 1)}
        r["area_ratio_old_over_new"] = round(r["old"]["area_px"] / r["new"]["area_px"], 3)
        r["scale_area_match"] = round(r["area_ratio_old_over_new"] ** 0.5, 3)
        r["scale_height_match"] = round(r["old"]["height_px"] / r["new"]["height_px"], 3)
        r["scale_body_area_match"] = round((r["old"]["body_area_px"] / r["new"]["body_area_px"]) ** 0.5, 3)
        r["scale_body_height_match"] = round(r["old"]["body_height_px"] / r["new"]["body_height_px"], 3)
        res[fid] = r; print(fid, json.dumps(r))
        S = Image.new("RGB", (640, 320)); [S.paste(c, (i * 320, 0)) for i, c in enumerate(strip)]; S.save(P / "shots" / f"size_{fid}.png")
    b.close()
(P / "work/screen_size.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
