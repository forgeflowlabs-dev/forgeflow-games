"""Colour clusters of a base-colour texture (filled texels only), with HSV and body-height stats, to set recolour bands.
usage: python -I tex_clusters.py <fighter> <material> [k=12]"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.cluster.vq import kmeans2
sys.path.insert(0, str(Path(__file__).resolve().parent))
from skin_recolor import rgb2hsv
P = Path(__file__).resolve().parent.parent
fid, mat = sys.argv[1], sys.argv[2]; k = int(sys.argv[3]) if len(sys.argv) > 3 else 12
a = np.asarray(Image.open(P / "work/tex" / fid / "base" / f"{mat}.webp").convert("RGB"), np.float64) / 255
A = np.load(P / "work/tex" / fid / f"{mat}_attr.npz")["A"]
m = ~np.isnan(A[..., 0])
rng = np.random.default_rng(1)
sel = np.flatnonzero(m.ravel()); sel = rng.choice(sel, min(60000, len(sel)), replace=False)
px = a.reshape(-1, 3)[sel]; h_ = A[..., 0].ravel()[sel]
cent, lab = kmeans2(px, k, seed=2, minit="++")
H, S, V = rgb2hsv(px)
for c in np.argsort(-np.bincount(lab, minlength=k)):
    w = lab == c
    if w.sum() == 0:
        continue
    hh = H[w]; print(f"c{c:2d} share {w.mean():.3f} rgb {tuple((cent[c]*255).astype(int))} hue p10/50/90 {np.percentile(hh,10):5.0f} {np.median(hh):5.0f} {np.percentile(hh,90):5.0f}"
          f" sat {np.median(S[w]):.2f} val p10/50/90 {np.percentile(V[w],10):.2f} {np.median(V[w]):.2f} {np.percentile(V[w],90):.2f} bodyH p10/50/90 {np.percentile(h_[w],10):.2f} {np.median(h_[w]):.2f} {np.percentile(h_[w],90):.2f}")
