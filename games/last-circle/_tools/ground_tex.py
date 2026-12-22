#!/usr/bin/env python
"""ground_tex - pack the town ground's detail strips (desktop HIGH / ULTRA only: maps.js GND_FILES / loadGroundDetail; w10_gfx, owner 2026-12-21).

    python _tools/ground_tex.py --concrete F:/lc_p23/r5/world/dl/Concrete047A        # writes assets/tex/gnd_detail.jpg + assets/tex/gnd_normal.jpg

Each strip is 1024 px wide and 4 x 1024 px tall, one layer per surface, saved as a JPEG:
  0 asphalt   the aggregate of sidewalk_concrete.jpg (Poly Haven asphalt_04, CC0, already shipped), relief from its own light / dark
  1 concrete  Concrete047A (ambientCG, CC0): its photo's grain, its displacement's pits, its own OpenGL normal and roughness
  2 earth     ground_grass_rock.jpg (Poly Haven aerial_grass_rock, CC0, already shipped): its soil and pebbles, relief from its own light / dark
  3 worn road road_asphalt.jpg (Poly Haven aerial_asphalt_01, CC0, already shipped): its cracks, tyre marks and patches - the far sample of the asphalt (no relief: only its light / dark is read)
  gnd_detail.jpg  R = the photo's linear luminance / its own wide blur, x 128 / its mean (128 = 1.0: a surface keeps its vertex colour on average),
                  G = roughness offset (128 = the material's own), B = 0
  gnd_normal.jpg  R, G = the tangent normal's x (world +x) and z (world +z) (128 = flat), B = 0
maps.js joins the two into ONE RGBA 2D-array texture (ratio, rough, nx, nz)."""
import argparse
import glob
import os

import numpy as np
from PIL import Image

N = 1024
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(HERE, "assets", "tex")
LUM = np.array([0.2126, 0.7152, 0.0722])


def lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def blur(a, s):
    """gaussian with wrap-around, in the frequency domain (the photos tile, so must the blur)"""
    f = np.fft.fftfreq(N)
    g = np.exp(-2 * (np.pi * s) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * g))


def img(p, mode="RGB"):
    return np.asarray(Image.open(p).convert(mode).resize((N, N), Image.LANCZOS), dtype=np.float64)


def from_height(h, k):
    return -(np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k, -(np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k


def layer(L, sigma, gain, h=None, k=3.0, nrm=None, rough=None):
    r = L / np.maximum(blur(L, sigma), 1e-4)
    r = np.clip(1 + (r - 1) * gain, 0.25, 1.98)
    if h is None:
        h = blur(r, 0.7)
    nx, nz = from_height(h, k) if nrm is None else nrm
    ln = np.sqrt(nx * nx + nz * nz + 1)
    for _ in range(4):                       # the mean stays 1.0 after the clip
        r = np.clip(r / r.mean(), 0.2, 1.99)
    if rough is None:
        rough = (r - 1) * -0.25              # (worn, lighter stones a little smoother than the binder between them)
    return r, np.clip(rough, -0.5, 0.5), nx / ln, nz / ln


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--concrete", required=True)
    ap.add_argument("--out", default=TEX)
    ap.add_argument("--quality", type=int, default=80)
    a = ap.parse_args()
    cf = lambda kind: glob.glob(os.path.join(a.concrete, "*_%s.jpg" % kind))[0]
    asp = lin(img(os.path.join(TEX, "sidewalk_concrete.jpg"))) @ LUM
    con = lin(img(cf("Color"))) @ LUM
    dsp = img(cf("Displacement"), "L") / 255.0
    dsp = dsp - blur(dsp, 24)
    nm = img(cf("NormalGL")) / 127.5 - 1.0
    ro = img(cf("Roughness"), "L") / 255.0
    wrn = lin(img(os.path.join(TEX, "road_asphalt.jpg"))) @ LUM
    ear = lin(img(os.path.join(TEX, "ground_grass_rock.jpg"))) @ LUM
    out = [layer(asp, 28, 1.35, k=0.9),
           # (image rows run down = world +z; an OpenGL normal's +y runs up the image = world -z)
           layer(con * np.exp(2.2 * dsp), 40, 1.0, nrm=(nm[..., 0] * 1.6, -nm[..., 1] * 1.6), rough=(ro - ro.mean()) * 1.5),
           layer(ear, 30, 0.8, k=0.9),
           layer(wrn, 170, 1.0, k=0.0)]
    det = np.vstack([np.dstack([r * 128, 128 + g * 255, np.zeros_like(r)]) for r, g, _, _ in out])
    nor = np.vstack([np.dstack([128 + x * 127, 128 + z * 127, np.zeros_like(x)]) for _, _, x, z in out])
    for nme, (r, g, x, z) in zip(("asphalt", "concrete", "earth", "worn road"), out):
        print("%-9s ratio mean %.4f sd %.3f p2 %.2f p98 %.2f | rough sd %.3f | slope rms %.3f" % (nme, r.mean(), r.std(), np.percentile(r, 2), np.percentile(r, 98), g.std(), np.sqrt((x * x + z * z).mean())))
    for name, arr in (("gnd_detail.jpg", det), ("gnd_normal.jpg", nor)):
        p = os.path.join(a.out, name)
        Image.fromarray(np.clip(arr + 0.5, 0, 255).astype(np.uint8), "RGB").save(p, quality=a.quality, subsampling=0, optimize=True)
        print("wrote %s %.0f KB" % (p, os.path.getsize(p) / 1024))


if __name__ == "__main__":
    main()
