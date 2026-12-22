#!/usr/bin/env python
"""surf2k_tex - pack the CC0 2K surface photos that desktop HIGH / ULTRA load (runtime/3d/royale/surf2k.js; owner 2026-12-21: 2K walls, crisp grass and sand).

    python -I _tools/surf2k_tex.py --bld F:/lc_p23/r9/gfx/dl2k --ph F:/lc_p23/r9/walls/dl/ph --lib F:/3d-asset-packs/terrain-textures

Writes assets/tex/hi/<name>.avif, GREY AVIFs (~40 % smaller than JPEG at the same error), planes stacked top to bottom (uncorrelated planes code badly in one
colour image; one file per layer keeps every image within 8192 px). A set photographed 2:1 (painted plaster, siding, sheet metal) keeps 1024 rows per plane: the
loader stretches it to the square layer, as building_tex.py did.
  b<layer>.avif     a wall / roof layer of building_tex.LAYERS at 2048 px: lum ratio, [joint mask], normal x, normal y. The SAME recipe as building_tex.py at 4x the
                    resolution (blur sigmas x4), every plane shifted / scaled so its mean and contrast at 512 px are the shipped 512 px layer's: sharper, not different
  t_<photo>.avif    a terrain photo at 2048 px: sqrt( linear / linear mean / 4 ) per channel, R, G, B
  n_<name>.avif     a close-up layer at 1024 px: lum ratio (high-passed), roughness departure (0.5 = none), normal x, normal y
Rows are flipped like building_tex.py for b* and n* (row 0 = the photo's bottom); the terrain photos stay as TextureLoader's flipY gave them (row 0 = bottom too).
Licences: ambientCG and Poly Haven, all CC0 1.0 - see CREDITS.md."""
import argparse
import glob
import importlib.util
import os

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location("building_tex", os.path.join(HERE, "building_tex.py"))
BT = importlib.util.module_from_spec(_s)
_s.loader.exec_module(BT)
TEX = os.path.join(os.path.dirname(HERE), "assets", "tex")
WALLS = [0, 1, 2, 3, 4, 5, 10]        # brick, both plasters, board siding, roof tiles, concrete, corrugated steel
N = 2048
LUM = np.array([0.2126, 0.7152, 0.0722])


def rd(d, kind, mode, n):
    f = glob.glob(os.path.join(d, "*_%s.jpg" % kind))
    if len(f) != 1:
        raise SystemExit("%s: %d files for %s" % (d, len(f), kind))
    im = Image.open(f[0]).convert(mode)
    if im.size[0] != n or im.size[1] not in (n, n // 2):
        raise SystemExit("%s is %s, wanted %d" % (f[0], im.size, n))
    return np.asarray(im, dtype=np.float64)


def blur(a, s):
    return gaussian_filter(a, (s * a.shape[0] / a.shape[1], s), mode="wrap", truncate=3.0)


def down(a, k):
    return a.reshape(a.shape[0] // k, k, a.shape[1] // k, k).mean((1, 3))


def match(p, ref):
    """p (2048) with the mean and the standard deviation its 512 px reduction must share with the shipped layer"""
    d = down(p, 4) if p.shape[0] == N else p.reshape(512, 2, 512, 4).mean((1, 3))
    k = min(1.15, max(0.6, ref.std() / max(d.std(), 1e-6)))        # (capped: a nearly flat plane's contrast is the old JPEG's noise)
    return (p - d.mean()) * k + ref.mean(), k


def save(path, planes, q):
    a = np.clip(np.vstack(planes) + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(a).save(path, quality=q, speed=3)
    b = np.asarray(Image.open(path).convert("L"), dtype=np.float64)
    n = planes[0].shape[0]
    err = [round(float(np.sqrt(((b[i * n:(i + 1) * n] - np.clip(p, 0, 255)) ** 2).mean())), 2) for i, p in enumerate(planes)]
    print("%-16s %5d KB  %dx%d  rms error per plane %s" % (os.path.basename(path), os.path.getsize(path) // 1024, a.shape[1], a.shape[0], err))
    return os.path.getsize(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bld", required=True)
    ap.add_argument("--ph", required=True)
    ap.add_argument("--lib", required=True)
    ap.add_argument("--out", default=os.path.join(TEX, "hi"))
    ap.add_argument("--only", default=None, help="comma list of file stems: write just these (b10,n_sand)")
    ap.add_argument("--quality", type=int, default=50)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    tot = 0
    old = np.asarray(Image.open(os.path.join(TEX, "bld_detail.jpg")).convert("RGB"), dtype=np.float64)
    oln = np.asarray(Image.open(os.path.join(TEX, "bld_normal.jpg")).convert("RGB"), dtype=np.float64)
    want = lambda n: not a.only or n in a.only.split(",")  # noqa: E731
    for l in WALLS:
        if not want("b%d" % l):
            continue
        sid, joints, sig = BT.LAYERS[l][:3]
        cav = BT.LAYERS[l][3] if len(BT.LAYERS[l]) > 3 else None
        d = os.path.join(a.bld, sid)
        L = BT.lin(rd(d, "Color", "RGB", N)) @ LUM
        hp = L / np.maximum(blur(L, sig * 4.0), 1e-4)
        if cav:
            h = rd(d, "Displacement", "L", N) / 255.0
            hp = hp * np.exp(cav[1] * (h - blur(h, cav[0] * 4.0)))
        o = old[l * 512:(l + 1) * 512]
        R, k = match(hp[::-1] * 128.0, o[..., 0])
        planes = [R]
        if joints:
            dp = rd(d, "Displacement", "L", N)
            t, lo = np.percentile(dp, 14), np.percentile(dp, 2)
            planes.append((np.clip((t - dp) / max(1.0, t - lo), 0, 1) * 255.0)[::-1])
        nm = rd(d, "NormalGL", "RGB", N)[::-1]
        ks = [round(float(k), 3)]
        for c in (0, 1):
            p, k = match(nm[..., c], oln[l * 512:(l + 1) * 512, :, c])
            planes.append(p)
            ks.append(round(float(k), 3))
        print("%-20s contrast match %s%s" % (sid, ks, (" mask mean %.1f vs %.1f" % (planes[1].mean(), o[..., 1].mean())) if joints else ""))
        tot += save(os.path.join(a.out, "b%d.avif" % l), planes, a.quality)
    for nm in ("aerial_grass_rock", "aerial_beach_01", "aerial_sand"):
        if not want("t_" + nm):
            continue
        c = BT.lin(rd(os.path.join(a.ph, nm), "diff_2k", "RGB", N))[::-1]
        r = np.sqrt(np.clip(c / c.mean((0, 1)) / 4.0, 0, 1)) * 255.0
        tot += save(os.path.join(a.out, "t_%s.avif" % nm), [r[..., i] for i in range(3)], a.quality)
    for nm, d, sig, cav in (("grass", "grass", 24, 0.5), ("sand", "sand", 16, 0.8)):
        if not want("n_" + nm):
            continue
        d = os.path.join(a.lib, d)
        L = BT.lin(rd(d, "Color", "RGB", 1024)) @ LUM
        h = rd(d, "Displacement", "L", 1024) / 255.0
        hp = L / np.maximum(blur(L, sig), 1e-4) * np.exp(cav * (h - blur(h, sig)))
        hp /= hp.mean()
        ro = rd(d, "Roughness", "L", 1024)
        ng = rd(d, "NormalGL", "RGB", 1024)
        print("near %-6s ratio p5 %.2f p95 %.2f, normal std %.1f %.1f" % (nm, np.percentile(hp, 5), np.percentile(hp, 95), ng[..., 0].std(), ng[..., 1].std()))
        # (the mean of a slope plane is 128: a tilt left in it would lean the whole ground)
        tot += save(os.path.join(a.out, "n_%s.avif" % nm), [p[::-1] for p in (hp * 128.0, ro - ro.mean() + 128.0, ng[..., 0] - ng[..., 0].mean() + 128.0, ng[..., 1] - ng[..., 1].mean() + 128.0)], a.quality)
    print("total %.2f MB" % (tot / 1048576))


if __name__ == "__main__":
    main()
