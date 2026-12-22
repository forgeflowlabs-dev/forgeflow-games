#!/usr/bin/env python3
"""gun_hd.py - the HIGH / ULTRA gun art (dev-only; _tools/ never ships).

1. assets/props/wpn_hd/detail.avif : 512 x 1536 strip, three tiling close-up layers (steel, polymer, wood): R,G = normal xy, B = tone (0.5 neutral).
   Steel tone = ambientCG Metal009 + Plastic010 roughness (high-passed) + drawn hairline scratches; polymer = drawn cast stipple + Plastic013A smudges;
   wood = ambientCG Wood051 normal + colour. All ambientCG sets are CC0 1.0. Tiling is kept by wrapping every filter.
2. assets/props/wpn_hd/{burst,dmr,lmg}_{c,n}.avif + .uv : real textures for the three flat CC0 guns. Input = the Blender bake (work tool gun_bake.py):
   unwrap, ambient occlusion and a 1.6 mm bevelled normal of the SAME triangles in the corner order weapons.js mergeColoured builds.
   c = albedo (sRGB: the part colour x occlusion x wood grain / streaks, bare metal on worn edges), n = normal xy (three's derivative tangent frame) +
   blue = edge wear (0 = none). uv = Uint16 pairs / 65535, one per corner.

    python _tools/gun_hd.py --work F:/lc_p23/r9/chars
"""
import argparse, os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt, map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "assets", "props", "wpn_hd")
D = 512


def lum(p, size=D):
    a = np.asarray(Image.open(p).convert("RGB").resize((size, size), Image.LANCZOS), np.float64) / 255
    return a @ [.2126, .7152, .0722]


def hp(a, s):                                     # high-pass, unit variance, wrapped
    b = a - gaussian_filter(a, s, mode="wrap")
    return b / max(1e-9, b.std())


def nrm(h, k):                                    # height -> normal xy (three / glTF green up)
    return -(np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k


def scratches(rng, n):
    a = np.zeros((D, D))
    for _ in range(n):
        x, y, t, L = rng.random() * D, rng.random() * D, rng.normal(0, .5), rng.uniform(20, 150)
        v = rng.uniform(.3, 1)
        for s in np.arange(0, L, .5):
            f = np.sin(np.pi * s / L) * v
            a[int(y + np.sin(t) * s) % D, int(x + np.cos(t) * s) % D] = max(a[int(y + np.sin(t) * s) % D, int(x + np.cos(t) * s) % D], f)
    return gaussian_filter(a, .55, mode="wrap") * 2


def detail(work):
    rng = np.random.default_rng(1221)
    dl = lambda s, k: os.path.join(work, "dl", s, k + ".png")
    out = []
    sc = scratches(rng, 90)
    st = .10 * hp(lum(dl("Metal009", "Roughness")), 14) + .05 * hp(lum(dl("Plastic010", "Roughness")), 30)
    nx, ny = nrm(gaussian_filter(st, .7, mode="wrap") * .5 - sc * .8, .55)
    out.append((nx, ny, .5 + st * .8 + sc * .45))
    g = hp(gaussian_filter(rng.random((D, D)), 1.5, mode="wrap"), 8)
    nx, ny = nrm(np.maximum(g, -.6), .16)
    out.append((nx, ny, .5 + .035 * g + .07 * hp(lum(dl("Plastic013A", "Roughness")), 40)))
    n = np.asarray(Image.open(dl("Wood051", "NormalGL")).convert("RGB").resize((D, D), Image.LANCZOS), np.float64) / 127.5 - 1
    out.append((n[..., 0] * 1.6, n[..., 1] * 1.6, .5 + .13 * hp(lum(dl("Wood051", "Color")), 40)))
    im = np.concatenate([np.stack([x * .5 + .5, y * .5 + .5, b], -1) for x, y, b in out])
    im = np.uint8(np.clip(im * 255 + .5, 0, 255))
    p = os.path.join(OUT, "detail.avif")
    Image.fromarray(im).save(p, "AVIF", quality=72, subsampling="4:4:4", speed=4)
    Image.fromarray(im).save(os.path.join(work, "detail.png"))
    print("detail.avif", os.path.getsize(p))


def part(n):                                      # the classes weapons.js partClass gives (steel, polymer, wood, bright)
    n = n.lower()
    return 3 if any(k in n for k in ("brass", "gold", "yellow", "white")) else 2 if any(k in n for k in ("brown", "wood", "chestnut", "bole")) else 1 if "grey" in n or "gray" in n else 0


def gun(work, g, size=1024):
    sys.path.insert(0, os.path.join(work, "tools"))
    import bake as B                              # raster() / frame(): the character bake's texel frame
    z = np.load(os.path.join(work, "geo", "gun_%s.npz" % g))
    P, N, M, UV = z["P"].astype(np.float32), z["N"].astype(np.float32), z["M"], z["UV"].reshape(-1, 2)
    S = B.S
    uq = np.round(np.clip(UV, 0, 1) * 65535).astype("<u2")
    uq.tofile(os.path.join(OUT, g + ".uv"))
    U = (uq / 65535).astype(np.float32)
    F = np.arange(len(P)).reshape(-1, 3)
    Z = lambda: np.zeros((S, S, 3), np.float32)
    oP, oN, oT, oB, cnt = Z(), Z(), Z(), Z(), np.zeros((S, S), np.int32)
    B.raster(P, N, U, F, S, oP, oN, oT, oB, cnt)
    names = [str(x) for x in z["names"]]
    k = np.array([part(n) for n in names], np.float32)[M]
    tid = np.full((S, S), -1, np.int64)
    # (part class and colour are flat per triangle: read through a triangle-id pass)
    paint(U, F, S, tid)
    cov = tid >= 0
    kc = k[tid * 3] * cov
    lc = z["cols"][M[tid * 3]] * cov[..., None]
    L = lc @ [.2126, .7152, .0722]
    f = np.where((L < .018) & cov, .018 / np.maximum(L, 1e-5), 1)      # the gunmetal floor of mergeColoured
    lc = lc * f[..., None]
    bn = np.load(os.path.join(work, "geo", "gun_%s_NORMAL.npy" % g))[..., :3] * 2 - 1
    ao = np.load(os.path.join(work, "geo", "gun_%s_AO.npy" % g))[..., 0]
    good = cov & (np.linalg.norm(bn, axis=-1) > .5)
    W = bn / np.maximum(1e-6, np.linalg.norm(bn, axis=-1, keepdims=True))
    # the bake sees flat facets: only the bevel's DIFFERENCE from the facet goes onto the model's own (smooth) normal, so a rounded rim stays round
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]).astype(np.float64)
    fn = (fn / np.maximum(1e-12, np.linalg.norm(fn, axis=1, keepdims=True)))[tid]
    turn = np.clip(1 - (W * fn).sum(-1), 0, .3) / .3 * good
    W = oN + (W - fn)
    W = W / np.maximum(1e-6, np.linalg.norm(W, axis=-1, keepdims=True))
    T, Bt = B.frame(oT, oB, oN)
    A = np.stack([T, Bt, oN], -1).astype(np.float64)
    ok = good & (np.abs(np.linalg.det(A)) > 1e-3) & ((W * oN).sum(-1) > .3)
    x = np.zeros((S, S, 3)); x[..., 2] = 1
    x[ok] = np.linalg.solve(A[ok], W[ok].astype(np.float64)[..., None])[..., 0]
    x[..., 1] *= -1
    x /= np.maximum(1e-6, np.linalg.norm(x, axis=-1, keepdims=True))
    # wear: where the bevel turns the normal, on open (not occluded) edges, broken up by a real scratched-metal map in object space
    n3 = lambda s, kk, t: box(work, s, kk, oP, oN, t)
    br = n3("Plastic010", "Roughness", .16); br = (br - br[cov].mean()) / br[cov].std()
    st = n3("Metal009", "Roughness", .14); st = (st - st[cov].mean()) / st[cov].std()
    edge = turn
    wear = np.clip((edge * 1.5 + .28 * br * (edge > .02) - .25), 0, 1) * np.clip((ao - .55) / .3, 0, 1)
    wk = np.choose(kc.astype(int), [1., .45, .5, .7])
    wear = wear * wk
    wood = n3("Wood051", "Color", .22); wood = np.clip(wood / wood[cov].mean(), .35, 2.2)
    tone = np.choose(kc.astype(int), [1 + .10 * st + .05 * br, 1 + .07 * br, .35 + .65 * wood + .04 * br, 1 + .05 * st])
    bare = np.stack([np.choose(kc.astype(int), v) for v in ([.17, .10, .30, .75], [.175, .102, .16, .56], [.185, .108, .09, .22])], -1)
    a = lc * np.clip(tone, .3, 2)[..., None] * (.35 + .65 * np.clip(ao, 0, 1) ** 1.2)[..., None]
    a = a * (1 - wear[..., None]) + bare * wear[..., None]
    _, ix = distance_transform_edt(~cov, return_indices=True)
    a, x, wear = a[ix[0], ix[1]], x[ix[0], ix[1]], wear[ix[0], ix[1]]
    r = S // size
    dn = lambda v: v.reshape(size, r, size, r, -1).mean((1, 3))
    a, x, wear = dn(a), dn(x), dn(wear[..., None])
    x /= np.maximum(1e-6, np.linalg.norm(x, axis=-1, keepdims=True))
    s = np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-9) ** (1 / 2.4) - .055)
    for nm, im, kw in (("c", s * 255, dict(quality=70, subsampling="4:2:0")), ("n", np.concatenate([x[..., :2] * 127.5 + 127.5, wear * 255], -1), dict(quality=66, subsampling="4:4:4"))):
        im = Image.fromarray(np.uint8(np.clip(im + .5, 0, 255)))
        p = os.path.join(OUT, "%s_%s.avif" % (g, nm)); im.save(p, "AVIF", speed=4, **kw); im.save(os.path.join(work, "gun_%s_%s.png" % (g, nm)))
        print(os.path.basename(p), os.path.getsize(p), flush=True)
    print(g, "corners", len(P), "uv", uq.nbytes, "cover %.3f" % cov.mean(), "normal solved %.4f" % (ok.sum() / cov.sum()), "worn %.3f" % (wear > .3).mean())


def box(work, s, kk, P, N, tile):                 # box projection in object space, grain (image x) along the barrel (z)
    t = lum(os.path.join(work, "dl", s, kk + ".png"), 1024)
    ax = np.abs(N).argmax(-1)
    u = np.where(ax == 2, P[..., 0], P[..., 2]) / tile
    v = np.where(ax == 1, P[..., 0], P[..., 1]) / tile
    return map_coordinates(t, [(v % 1) * 1024, (u % 1) * 1024], order=1, mode="wrap")


def paint(U, F, S, tid):
    import numba as nb
    @nb.njit
    def go(U, F, S, tid):
        for f in range(F.shape[0]):
            a, b, c = F[f]
            x0 = U[a, 0] * S - .5; y0 = U[a, 1] * S - .5; x1 = U[b, 0] * S - .5; y1 = U[b, 1] * S - .5; x2 = U[c, 0] * S - .5; y2 = U[c, 1] * S - .5
            d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
            if abs(d) < 1e-9: continue
            for y in range(max(0, int(np.ceil(min(y0, y1, y2)))), min(S - 1, int(np.floor(max(y0, y1, y2)))) + 1):
                for x in range(max(0, int(np.ceil(min(x0, x1, x2)))), min(S - 1, int(np.floor(max(x0, x1, x2)))) + 1):
                    w1 = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / d; w2 = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / d
                    if w1 >= -1e-3 and w2 >= -1e-3 and w1 + w2 <= 1.001: tid[y, x] = f
    go(U.astype(np.float64), F, S, tid)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--work", required=True); ap.add_argument("--only")
    o = ap.parse_args(); os.makedirs(OUT, exist_ok=True)
    if not o.only: detail(o.work)
    for g in ([o.only] if o.only else ["burst", "dmr", "lmg"]): gun(o.work, g)
