"""k-means colour groups of a base-colour texture, with each group's HSV and where it sits on the body (rest pose).
usage: python -I colour_probe.py <fid> <material> [k=10]"""
import sys, colorsys
from pathlib import Path
import numpy as np, cv2
from PIL import Image
P = Path(__file__).resolve().parent.parent
fid, mat = sys.argv[1], sys.argv[2]; K = int(sys.argv[3]) if len(sys.argv) > 3 else 10
img = np.asarray(Image.open(P / "build/_skins" / fid / "base" / f"{mat}.webp").convert("RGB").resize((1024, 1024)), np.float32)
xyz = np.load(P / "build/_geo" / fid / f"{mat}_xyz.npy"); cov = np.load(P / "build/_geo" / fid / f"{mat}_cov.npy")
X = img[cov]; Q = xyz[cov]
lab = cv2.cvtColor((X[None] / 255).astype(np.float32), cv2.COLOR_RGB2LAB)[0]
_, lbl, cen = cv2.kmeans(lab, K, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 0.2), 3, cv2.KMEANS_PP_CENTERS, )
lbl = lbl.ravel()
rows = []
for k in range(K):
    m = lbl == k; c = X[m].mean(0) / 255; h, s, v = colorsys.rgb_to_hsv(*c)
    q = Q[m]
    rows.append((m.mean(), k, h * 360, s, v, np.percentile(q[:, 1], [10, 50, 90]), np.median(q[:, 0]), np.median(q[:, 2]), np.percentile(np.abs(q[:, 0]), 90)))
for r in sorted(rows, reverse=True):
    print(f"share {r[0]:.3f} h {r[2]:5.0f} s {r[3]:.2f} v {r[4]:.2f}  y10/50/90 {r[5][0]:.2f}/{r[5][1]:.2f}/{r[5][2]:.2f}  x {r[6]:+.2f} z {r[7]:+.2f} |x|90 {r[8]:.2f}")
