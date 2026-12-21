"""UV-space attribute maps (rest pose) so recolour rules can be gated by body region (vale_final_B, 2026-12-20).
For each textured material: per-texel normalized height h (0 = feet, 1 = top of the body material), x, z (body-normalized,
same scale as h), dominant bone index. Empty texels (UV padding) = NaN / -1; filled texels are dilated 6 px into padding.
usage: python -I texmap.py <fighter> [size=2048] -> work/tex/<f>/<mat>_attr.npz + <mat>_hmap.png (debug)"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

P = Path(__file__).resolve().parent.parent
fid = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 2048
G = json.load(open(P / "work" / "tex" / fid / "geom.json", encoding="utf-8"))
body = np.array(G["Material_0"]["pos"]).reshape(-1, 3)
y0, y1 = body[:, 1].min(), body[:, 1].max(); S = y1 - y0
cx, cz = np.median(body[:, 0]), np.median(body[:, 2])
for mat, g in G.items():
    pos = np.array(g["pos"]).reshape(-1, 3); uv = np.array(g["uv"]).reshape(-1, 2); idx = np.array(g["idx"]).reshape(-1, 3)
    j0 = np.array(g["joint0"]) if g["joint0"] else np.zeros(len(pos), int)
    att = np.stack([(pos[:, 1] - y0) / S, (pos[:, 0] - cx) / S, (pos[:, 2] - cz) / S], 1)
    A = np.full((N, N, 3), np.nan); BONE = np.full((N, N), -1, np.int32)
    px = uv * N - 0.5
    for t in idx:
        p = px[t]; a = att[t]
        x0, x1 = int(np.floor(p[:, 0].min())), int(np.ceil(p[:, 0].max())); yy0, yy1 = int(np.floor(p[:, 1].min())), int(np.ceil(p[:, 1].max()))
        x0, yy0 = max(x0, 0), max(yy0, 0); x1, yy1 = min(x1, N - 1), min(yy1, N - 1)
        if x1 < x0 or yy1 < yy0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(yy0, yy1 + 1))
        d = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
        if abs(d) < 1e-12:
            continue
        l0 = ((p[1, 1] - p[2, 1]) * (X - p[2, 0]) + (p[2, 0] - p[1, 0]) * (Y - p[2, 1])) / d
        l1 = ((p[2, 1] - p[0, 1]) * (X - p[2, 0]) + (p[0, 0] - p[2, 0]) * (Y - p[2, 1])) / d
        l2 = 1 - l0 - l1
        m = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        if not m.any():
            continue
        v = l0[m, None] * a[0] + l1[m, None] * a[1] + l2[m, None] * a[2]
        A[Y[m], X[m]] = v
        k = np.argmax(np.stack([l0[m], l1[m], l2[m]], 1), 1)
        BONE[Y[m], X[m]] = j0[t][k]
    filled = ~np.isnan(A[..., 0])
    # dilate into padding: nearest filled texel within 6 px
    d, (iy, ix) = ndimage.distance_transform_edt(~filled, return_indices=True)
    near = d <= 6
    A[near] = A[iy[near], ix[near]]; BONE[near] = BONE[iy[near], ix[near]]
    np.savez_compressed(P / "work" / "tex" / fid / f"{mat}_attr.npz", A=A.astype(np.float32), bone=BONE, bones=np.array(g["bones"]))
    h = np.nan_to_num(A[..., 0], nan=0); hm = np.zeros((N, N, 3), np.uint8)
    hm[..., 0] = np.clip(h * 255, 0, 255); hm[..., 1] = np.clip((A[..., 1] + 0.5) * 255 * ~np.isnan(A[..., 1]), 0, 255); hm[..., 2] = np.where(np.isnan(A[..., 0]), 0, 128)
    Image.fromarray(hm).resize((512, 512)).save(P / "work" / "tex" / fid / f"{mat}_hmap.png")
    print(fid, mat, "filled", round(float(filled.mean()), 3), "h range", float(np.nanmin(A[..., 0])), float(np.nanmax(A[..., 0])))
