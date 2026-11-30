"""Bake the harena's two sand textures (presentation spec PD-04, section 5.4).

    python tools/bake_sand.py            # writes assets/tex/sand_macro.webp + sand_detail.webp

1. sand_macro.webp, 1024 x 640, covering the arena floor's bounding box
   (87 x 55 m, ~8.5 cm per texel). RGB = the sand's base albedo at macro scale
   (sRGB-encoded; the GPU decodes it back to the linear values below), A = where
   rake furrows may appear. Everything slow and procedural the sand shader used
   to compute per pixel with two 4-octave noises is baked here once:
     - broad damp / dry patchiness,
     - trodden lanes between the four gates and a worn fighting ground,
     - darker sand banked against the podium wall,
     - fine mottling,
     - the rake mask: only the outer 6 m ring by the wall, broken up by noise and
       cut where the gate lanes cross it (no concentric rings across the floor).
   Palette (spec 5.4, values in the shader's linear space like the old
   (0.780, 0.648, 0.452)): dry 0xd9c08f, trodden 0xc4a877, damp 0xb09468.

2. sand_detail.webp, 1024 x 1024, tiled every 7 m: the luminance of the
   generated sand photo with its AO folded in (spec: "fold the AO map into the
   albedo and drop it"), normalised so its mean is 1.0 and stored at half scale
   (linear 0.5 = 1.0) so the shader can both darken and brighten.

Deterministic (fixed seed). No GPU, no network.
"""
from __future__ import annotations

import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.normpath(os.path.join(HERE, "..", "assets", "tex"))

A, B = 43.5, 27.5            # ARENA.floor semi-axes (runtime/data/arena_spec.js)
W, H = 1024, 640

DRY = np.array([0xD9, 0xC0, 0x8F]) / 255.0
TRODDEN = np.array([0xC4, 0xA8, 0x77]) / 255.0
DAMP = np.array([0xB0, 0x94, 0x68]) / 255.0

rng = np.random.default_rng(20261130)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def value_noise(cell_m: float) -> np.ndarray:
    """Smooth value noise with ~cell_m metre features, 0..1, on the W x H grid."""
    gw = max(2, int(round(2 * A / cell_m)) + 2)
    gh = max(2, int(round(2 * B / cell_m)) + 2)
    g = rng.random((gh, gw)).astype(np.float32)
    # Lattice coordinates of every texel, then smoothstep-weighted bilinear
    # (classic value noise) — no resampler quirks, identical on every machine.
    fx = (np.arange(W) + 0.5) / W * (gw - 1.001)
    fy = (np.arange(H) + 0.5) / H * (gh - 1.001)
    ix, iy = fx.astype(int), fy.astype(int)
    tx, ty = fx - ix, fy - iy
    tx = tx * tx * (3 - 2 * tx)
    ty = ty * ty * (3 - 2 * ty)
    g00 = g[iy[:, None], ix[None, :]]
    g10 = g[iy[:, None], ix[None, :] + 1]
    g01 = g[iy[:, None] + 1, ix[None, :]]
    g11 = g[iy[:, None] + 1, ix[None, :] + 1]
    top = g00 + (g10 - g00) * tx[None, :]
    bot = g01 + (g11 - g01) * tx[None, :]
    return np.clip(top + (bot - top) * ty[:, None], 0.0, 1.0)


def fbm(cell_m: float, octaves: int = 4) -> np.ndarray:
    v, amp, tot = 0.0, 1.0, 0.0
    for i in range(octaves):
        v = v + amp * value_noise(cell_m / (2 ** i))
        tot += amp
        amp *= 0.5
    v = v / tot
    lo, hi = np.percentile(v, 1), np.percentile(v, 99)
    return np.clip((v - lo) / (hi - lo), 0.0, 1.0)


def bake_macro():
    # Texel centres in world metres. sand.js uploads this as an ImageBitmap
    # with flipY OFF (so the alpha is never premultiplied away), so image row 0
    # is v = 0, i.e. z = -B.
    u = (np.arange(W) + 0.5) / W
    v = (np.arange(H) + 0.5) / H
    X = (u[None, :] - 0.5) * 2 * A
    Z = (v[:, None] - 0.5) * 2 * B
    X = np.broadcast_to(X, (H, W))
    Z = np.broadcast_to(Z, (H, W))

    # Distance to the podium wall along the ray from the centre (the same
    # measure the shader uses for the rake furrows).
    r = np.sqrt((X / A) ** 2 + (Z / B) ** 2)
    rad = np.sqrt(X ** 2 + Z ** 2)
    wall = np.where(r > 1e-4, rad * (1.0 / np.maximum(r, 1e-4) - 1.0), A)

    patch = fbm(11.0, 4)
    mottle = fbm(1.8, 3)
    wob = fbm(14.0, 2) - 0.5
    breakup = fbm(3.0, 3)

    # Trodden lanes between opposite gates, wobbling, soft-edged, and the worn
    # ground in the middle where most bouts are fought.
    lane_major = smoothstep(4.2, 1.6, np.abs(Z + 3.0 * wob))
    lane_minor = smoothstep(3.4, 1.2, np.abs(X - 2.4 * wob))
    centre = smoothstep(1.05, 0.35, np.sqrt((X / 17.0) ** 2 + (Z / 12.0) ** 2))
    trod = np.maximum(np.maximum(lane_major * 0.80, lane_minor * 0.70), centre * 0.62)
    trod = trod * (0.62 + 0.38 * breakup)

    damp = smoothstep(0.60, 0.88, patch) * 0.75
    # Sand banked against the wall stays damp and dark (morning shade, the
    # attendants' water) — a soft 1.6 m band.
    damp = np.maximum(damp, smoothstep(1.6, 0.0, wall) * 0.55)

    col = DRY[None, None, :] * (1 - trod[..., None]) + TRODDEN[None, None, :] * trod[..., None]
    col = col * (1 - damp[..., None]) + DAMP[None, None, :] * damp[..., None]
    col = col * (1.0 + 0.05 * (mottle[..., None] - 0.5) * 2.0)
    # Large-scale tone drift so no two halves of the floor read identically.
    col = col * (1.0 + 0.05 * (patch[..., None] - 0.5))
    # The palette steps are ~10 %; under a bright sun ACES's shoulder squeezes
    # them to nothing on screen, so widen them 1.35x around the floor's mean.
    inside = r < 1.0
    mean = col[inside].mean(0)
    col = mean + (col - mean) * 1.35
    col = np.clip(col, 0.0, 1.0)

    # Rake mask: outer 6 m ring only, broken by noise, cut by the gate lanes.
    rake = smoothstep(6.0, 4.2, wall) * smoothstep(0.25, 0.9, wall)
    rake = rake * smoothstep(0.18, 0.50, breakup)
    rake = rake * (1.0 - np.maximum(lane_major, lane_minor) * 0.9)
    rake = np.clip(rake, 0.0, 1.0)

    srgb = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.power(col, 1 / 2.4) - 0.055)
    rgba = np.dstack([srgb, rake[..., None]])
    img = Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    out = os.path.join(TEX, "sand_macro.webp")
    # exact=True: without it the WebP encoder rewrites the RGB under fully
    # transparent texels (here: the whole interior, where the rake mask is 0)
    # and the colour comes out as horizontal smears.
    img.save(out, "WEBP", quality=92, method=6, alpha_quality=90, exact=True)
    print("wrote", out, os.path.getsize(out), "bytes",
          "| mean linear rgb", col.reshape(-1, 3).mean(0).round(3),
          "| rake coverage %.1f%%" % (100 * (rake > 0.2).mean()))


def bake_detail():
    alb = np.asarray(Image.open(os.path.join(TEX, "sand_arena_albedo.webp")).convert("RGB"), dtype=np.float32) / 255.0
    ao = np.asarray(Image.open(os.path.join(TEX, "sand_arena_ao.webp")).convert("L"), dtype=np.float32) / 255.0
    lin = np.where(alb <= 0.04045, alb / 12.92, ((alb + 0.055) / 1.055) ** 2.4)
    luma = lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    ao_lin = np.where(ao <= 0.04045, ao / 12.92, ((ao + 0.055) / 1.055) ** 2.4)
    # The old material applied the AO at intensity 0.5 to indirect light only;
    # folding sqrt(ao) into the grain keeps the crevices without the fetch.
    d = luma * np.sqrt(ao_lin)
    d = d / d.mean()
    stored = np.clip(d * 0.5, 0.0, 1.0)
    img = Image.fromarray((stored * 255 + 0.5).astype(np.uint8), "L").convert("RGB")
    out = os.path.join(TEX, "sand_detail.webp")
    img.save(out, "WEBP", quality=90, method=6)
    print("wrote", out, os.path.getsize(out), "bytes", "| detail p5/p50/p95",
          np.percentile(d, 5).round(3), np.percentile(d, 50).round(3), np.percentile(d, 95).round(3))


if __name__ == "__main__":
    bake_macro()
    bake_detail()
    sys.exit(0)
