"""suggested_art {height, scale} per fighter: on-screen size of the NEW model vs the OLD live model at the game camera
(pitch 52 deg, fixed yaw, Edge, transparent background). The game draws a fighter at native GLB size x art.scale
(actors.ts: model.scale.setScalar(scale * fit), fit = 1 for real models); art.height is the bar-anchor floor, i.e. the
model's own standing height. Both models are rendered at the same distance; on-screen size is linear in scale.
Metrics per frame: silhouette pixel height and pixel area (idle t=0.1/0.4/0.7, run t=0.25/0.75), yaws 0 and 35.
scale_area = old_scale * sqrt(area_old / area_new); scale_h = old_scale * (h_old / h_new). Body height = head-bone-free
measure: the rest bbox top (viewer bbox) without the prop is not separable, so the posed silhouette is used as-is.
usage: python -I measure_size.py -> work/size/size.json"""
import json, os, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image
P = Path(__file__).resolve().parent.parent
cat = json.load(open(P / "live/cat/catalog.json", encoding="utf-8"))
OLD = {f["id"]: f["art"] for f in cat["fighters"] if f["id"] in ("sukri", "ilsheta", "marund")}
frames = [("idle", 0.1, 0), ("idle", 0.4, 0), ("idle", 0.7, 35), ("run", 0.25, 0), ("run", 0.75, 35)]
jobs = []
for fid in OLD:
    for which, file in (("old", f"live/img/{fid}_art_model.glb"), ("new", f"../vale_meshy_fighters_B/build/{fid}/{fid}_2k.glb")):
        for clip, t, yaw in frames:
            jobs.append({"out": str(P / "work/size" / f"{fid}_{which}_{clip}_{t}_{yaw}.png"), "w": 900, "h": 900,
                         "q": f"file={file}&clip={clip}&t={t}&yaw={yaw}&pitch=52&cam=body&ty=0.9&d=9&fov=30&bg=none&grid=0"})
jf = P / "work/size/_jobs.json"; jf.parent.mkdir(parents=True, exist_ok=True); json.dump(jobs, open(jf, "w"))
subprocess.run([sys.executable, "-I", str(P / "tools/render.py"), str(jf)], check=True)
res = {}
for fid, art in OLD.items():
    m = {"old": [], "new": []}
    for which in m:
        for clip, t, yaw in frames:
            a = np.asarray(Image.open(P / "work/size" / f"{fid}_{which}_{clip}_{t}_{yaw}.png").convert("RGBA"))[..., 3] > 10
            ys = np.flatnonzero(a.any(1))
            m[which].append((int(ys.max() - ys.min() + 1), int(a.sum())))
    ho, ao = np.mean([x[0] for x in m["old"]]), np.mean([x[1] for x in m["old"]])
    hn, an = np.mean([x[0] for x in m["new"]]), np.mean([x[1] for x in m["new"]])
    res[fid] = {"old_art": {"height": art["height"], "scale": art["scale"]}, "px_height_old": round(ho, 1), "px_height_new": round(hn, 1),
                "px_area_old": round(ao), "px_area_new": round(an),
                "scale_match_area": round(art["scale"] * (ao / an) ** 0.5, 3), "scale_match_height": round(art["scale"] * ho / hn, 3)}
json.dump(res, open(P / "work/size/size.json", "w"), indent=1)
print(json.dumps(res, indent=1))
