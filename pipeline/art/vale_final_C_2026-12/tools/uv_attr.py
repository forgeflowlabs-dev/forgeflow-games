"""Rasterize each material's rest-pose world position into its UV layout (2026-12-20, final_C).
usage: python -I uv_attr.py <fid> [res=1024] -> build/_geo/<fid>/<material>_xyz.npy (res x res x 3, float32, metres;
uncovered texels filled from the nearest covered one) + <material>_cov.npy (bool). Used by skin_recolor_c.py for 3D
region rules (e.g. "the yoke", "below the knee")."""
import json, sys
from pathlib import Path
import numpy as np
from scipy import ndimage
P = Path(__file__).resolve().parent.parent
fid = sys.argv[1]; R = int(sys.argv[2]) if len(sys.argv) > 2 else 1024
G = P / "build" / "_geo" / fid
for f in sorted(G.glob("*.json")):
    d = json.load(open(f)); pos = np.array(d["pos"], np.float64).reshape(-1, 3); uv = np.array(d["uv"], np.float64).reshape(-1, 2)
    idx = np.array(d["idx"], np.int64).reshape(-1, 3)
    xyz = np.zeros((R, R, 3), np.float32); cov = np.zeros((R, R), bool)
    px = uv * R - 0.5
    for t in idx:
        a, b, c = px[t]; x0 = int(np.floor(min(a[0], b[0], c[0]))); x1 = int(np.ceil(max(a[0], b[0], c[0])))
        y0 = int(np.floor(min(a[1], b[1], c[1]))); y1 = int(np.ceil(max(a[1], b[1], c[1])))
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, R - 1), min(y1, R - 1)
        if x1 < x0 or y1 < y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-12: continue
        l1 = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / den
        l2 = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / den
        l3 = 1 - l1 - l2; m = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
        if not m.any(): continue
        p = l1[..., None] * pos[t[0]] + l2[..., None] * pos[t[1]] + l3[..., None] * pos[t[2]]
        yy, xx = gy[m], gx[m]; xyz[yy, xx] = p[m]; cov[yy, xx] = True
    _, (iy, ix) = ndimage.distance_transform_edt(~cov, return_indices=True)
    xyz = xyz[iy, ix]
    name = f.stem; np.save(G / f"{name}_xyz.npy", xyz); np.save(G / f"{name}_cov.npy", cov)
    print(fid, name, "coverage", round(float(cov.mean()), 3), "y", float(xyz[..., 1][cov].min()), float(xyz[..., 1][cov].max()))
