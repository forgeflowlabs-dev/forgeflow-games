"""background removal for flat-grey reference views (border-connected flood in Lab, as concepts/lisvel_v5_work/cut.py).
usage: python cut.py <src.png> <dst.png> [tol] ... pairs"""
import cv2, numpy as np, sys
from scipy import ndimage as ndi
def cut(src, dst, tol=16):
    im = cv2.imread(src); lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
    h, w = im.shape[:2]
    # row-wise background model (flat grey with a vertical gradient): median of the left/right edge strips
    L = np.median(lab[:, :8], axis=1); R = np.median(lab[:, -8:], axis=1)
    t = np.linspace(0, 1, w)[None, :, None]
    dv = lab - (L[:, None, :] * (1 - t) + R[:, None, :] * t)
    d = np.linalg.norm(dv, axis=2)
    # soft floor shadow (darker, same chroma) in the lowest 18 % of the frame counts as background (ardit_v5_post.py)
    sh = (dv[..., 0] < 0) & (dv[..., 0] > -40) & (np.linalg.norm(dv[..., 1:], axis=2) < 7)
    sh[:int(h * 0.82)] = False
    d = np.where(sh, 0, d)
    cand = d < tol
    lbl, n = ndi.label(cand)
    edge = set(np.unique(np.concatenate([lbl[0], lbl[-1], lbl[:, 0], lbl[:, -1]]))) - {0}
    cs = ndi.sum(cand, lbl, range(1, n + 1))
    md = ndi.median(d, lbl, range(1, n + 1))
    bg = np.isin(lbl, list(edge) + [i + 1 for i, x in enumerate(cs) if x > 600 and md[i] < 4.0])
    fg = ndi.binary_opening(~bg, iterations=1)
    lbl2, n2 = ndi.label(fg); sizes = ndi.sum(fg, lbl2, range(1, n2 + 1))
    keep = np.isin(lbl2, [i + 1 for i, s in enumerate(sizes) if s > 150])
    holes = ndi.binary_fill_holes(keep) & ~keep
    hl, hn = ndi.label(holes); hs = ndi.sum(holes, hl, range(1, hn + 1))
    keep = (keep | np.isin(hl, [i + 1 for i, x in enumerate(hs) if x < 400])) & ~bg
    a = cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 0.8)
    cv2.imwrite(dst, np.dstack([im, (a * 255).astype(np.uint8)])); print(dst, round(float(keep.mean()), 3))
a = sys.argv[1:]
import os
tol = float(os.environ.get("CUT_TOL", "16"))
for i in range(0, len(a) - 1, 2):
    cut(a[i], a[i + 1], tol)
