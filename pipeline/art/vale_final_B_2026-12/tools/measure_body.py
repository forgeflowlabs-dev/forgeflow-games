"""Body-only on-screen height (props beside the body excluded): silhouette rows inside a column band around the legs'
centre (band half-width = 0.16 x full silhouette height), front-ish frames (yaw 0) of measure_size.py renders."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
P = Path(__file__).resolve().parent.parent
res = json.load(open(P / "work/size/size.json", encoding="utf-8"))
for fid in ("sukri", "ilsheta", "marund"):
    out = {}
    for w in ("old", "new"):
        hs = []
        for fr in ("idle_0.1_0", "idle_0.4_0", "run_0.25_0"):
            a = np.asarray(Image.open(P / "work/size" / f"{fid}_{w}_{fr}.png").convert("RGBA"))[..., 3] > 10
            ys = np.flatnonzero(a.any(1)); y0, y1 = ys.min(), ys.max(); H = y1 - y0
            low = a[int(y1 - 0.3 * H):y1 + 1]; cx = int(np.median(np.nonzero(low)[1])); hw = int(0.16 * H)
            band = a[:, max(cx - hw, 0):cx + hw]; yb = np.flatnonzero(band.any(1))
            hs.append(int(yb.max() - yb.min() + 1))
        out[w] = float(np.mean(hs))
    r = res[fid]; r["px_body_height_old"] = round(out["old"], 1); r["px_body_height_new"] = round(out["new"], 1)
    r["scale_match_body_height"] = round(r["old_art"]["scale"] * out["old"] / out["new"], 3)
    print(fid, out, r["scale_match_body_height"])
json.dump(res, open(P / "work/size/size.json", "w"), indent=1)
