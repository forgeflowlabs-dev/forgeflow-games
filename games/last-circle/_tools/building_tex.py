#!/usr/bin/env python
"""building_tex - pack the CC0 ambientCG material sets into the two building detail strips the game loads on desktop medium and up
(maps.js BLD_FILES / loadBuildingTex; lane r5/world "buildings look", 2026-12-01).

    python _tools/building_tex.py --src F:/lc_p23/r5/world/dl      # writes assets/tex/bld_detail.jpg + assets/tex/bld_normal.jpg
    python _tools/building_tex.py --src F:/lc_p23/r5/world/dl,F:/lc_p23/r5/wf_build/s4/dl   # (several roots: each set is looked up in each, in order)

Each strip is 512 px wide and LAYERS x 512 px tall: one 512 x 512 layer per set, in LAYERS order, each layer flipped vertically (row 0 = the
photo's BOTTOM row, so the shader's planar v = world up reads the photo upright and the OpenGL normal's +y is world up), saved as a 4:4:4 JPEG.
  bld_detail.jpg  R = the photo's linear luminance divided by its own heavy blur (a high-pass "detail ratio": 128 = 1.0, so the photo's slow light /
                  dark blotches - what makes a repeat visible - are gone; the wall keeps its vertex colour on average), G = the joint mask
                  (mortar / grout / board gaps: 255 where the set's displacement is in its lowest band, 0 for sets without joints), B = 0
  bld_normal.jpg  R, G = the set's OpenGL normal x, y (128 = flat), B = 0
maps.js joins the two into ONE RGBA 2D-array texture (lum, mask, nx, ny): one texture read per building pixel for both the detail and the relief.
Licence: every set is CC0 1.0 (ambientCG, ambientcg.com) - see CREDITS.md.
"""
import argparse
import glob
import os

import numpy as np
from PIL import Image

# (asset id, joint mask?, high-pass blur sigma in px of the 512 layer) - the ORDER is the layer index maps.js BLD_CODES names. The plasters and the concrete
# keep only their fine grain (a small sigma): their cloudy blotches, laid over a whole pastel wall, read as camouflage / dirty marble
# A 4th field (round 2, 2026-12-08: the plasters' photos alone move a wall by +-5 % - Isla Viva's stucco streets and the rooms read as flat paint): the
# set's own DISPLACEMENT, high-passed at that sigma, as a cavity term exp(k x height) on the ratio - the trowel swirls / sand grain the relief carries
LAYERS = [
    ("Bricks101", True, 40),          # 0 brick
    ("Plaster001", False, 6, (10, 0.55)),          # 1 outside plaster / stucco (+ the trowel swirls of its displacement)
    ("PaintedPlaster017", False, 6, (10, 1.1)),    # 2 painted inside wall / ceiling (+ the sand-grain of its displacement)
    ("WoodSiding009", True, 40),      # 3 board siding (outside plank walls, inside plank walls)
    ("RoofingTiles013A", True, 40),   # 4 roof tiles
    ("Concrete047A", False, 10),      # 5 concrete (flat roofs, concrete floors, plinths)
    ("WoodFloor051", True, 40),       # 6 wood floor
    ("Tiles107", True, 10),           # 7 floor / wall tiles (the grout kept, the photo's smudges not)
    ("Fabric030", False, 20),         # 8 upholstery / curtains
    ("Wood051", False, 40),           # 9 furniture wood / doors
    ("CorrugatedSteel009", False, 40),  # 10 sheet metal
    # (r5 wf_build stage 3, 2026-12-09: the two furniture sets the owner's lead downloaded - maps.js codes 18 / 19 read them in place of the interim
    #  fabric / squeezed-wood stand-ins) the leather's colour photo is nearly flat: its pebbled grain lives in the displacement (cavity term, like the plasters)
    ("Leather037", False, 20, (6, 1.6)),  # 11 leather (sofas / armchairs)
    ("Metal009", False, 40),          # 12 brushed metal (appliances, racks, metal frames)
]
N = 512


def lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def blur_wrap(a, sigma):
    """separable gaussian with wrap-around (the sets tile, so must the blur)"""
    r = int(sigma * 3)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    out = a.copy()
    for ax in (0, 1):
        acc = np.zeros_like(out)
        for i, w in enumerate(k):
            acc += w * np.roll(out, i - r, axis=ax)
        out = acc
    return out


def load(d, kind, mode):
    f = glob.glob(os.path.join(d, "*_%s.jpg" % kind))
    if not f:
        return None
    return np.asarray(Image.open(f[0]).convert(mode).resize((N, N), Image.LANCZOS), dtype=np.float64)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "tex"))
    ap.add_argument("--quality", type=int, default=88)
    a = ap.parse_args()
    det, nor = [], []
    for entry in LAYERS:
        sid, joints, sig = entry[:3]
        cav = entry[3] if len(entry) > 3 else None
        d = next((os.path.join(r, sid) for r in a.src.split(",") if os.path.isdir(os.path.join(r, sid))), None)
        if d is None:
            raise SystemExit("set %s not found under %s" % (sid, a.src))
        col = load(d, "Color", "RGB")
        L = lin(col) @ np.array([0.2126, 0.7152, 0.0722])
        hp = L / np.maximum(blur_wrap(L, float(sig)), 1e-4)
        if cav:
            hgt = load(d, "Displacement", "L") / 255.0
            hp = hp * np.exp(cav[1] * (hgt - blur_wrap(hgt, float(cav[0]))))
        R = np.clip(hp * 128.0, 0, 255)
        G = np.zeros_like(R)
        if joints:
            dp = load(d, "Displacement", "L")
            if dp is not None:
                t = np.percentile(dp, 14)
                lo = np.percentile(dp, 2)
                G = np.clip((t - dp) / max(1.0, t - lo), 0, 1) * 255.0
        nm = load(d, "NormalGL", "RGB")
        det.append(np.dstack([R, G, np.zeros_like(R)])[::-1])
        nor.append(np.dstack([nm[..., 0], nm[..., 1], np.zeros_like(R)])[::-1])
        print("%-20s detail ratio p5 %.2f p50 %.2f p95 %.2f | joints %.1f %%" % (sid, np.percentile(hp, 5), np.percentile(hp, 50), np.percentile(hp, 95), (G > 128).mean() * 100))
    os.makedirs(a.out, exist_ok=True)
    for name, arr in (("bld_detail.jpg", det), ("bld_normal.jpg", nor)):
        im = Image.fromarray(np.clip(np.vstack(arr) + 0.5, 0, 255).astype(np.uint8), "RGB")
        p = os.path.join(a.out, name)
        im.save(p, quality=a.quality, subsampling=0, optimize=True)
        print("wrote %s %dx%d %.0f KB" % (p, im.size[0], im.size[1], os.path.getsize(p) / 1024))


if __name__ == "__main__":
    main()
