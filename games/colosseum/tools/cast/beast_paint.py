"""Texture painting for lane "beasts" (system Python: numpy + scipy + PIL).

Every texel of the UV layout is rasterised back to its triangle + barycentric weights, so any
per-vertex / per-corner quantity (standing-pose 3D position, normal, bone weights, source colour,
source UV) is known per texel. Patterns are then computed in 3D on the animal (cellular rosettes,
fur noise), never in UV space, so nothing smears or breaks across UV seams. Paint is done at 2x and
box-filtered down; empty texels are filled from the nearest island (gutter) before the downscale.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).resolve().parent
WORK = HERE / "_work" / "beasts"


def srgb2lin(c):
    c = np.asarray(c, np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, np.float64)
    if t.ndim == 1:
        t = t[:, None]
    return a * (1 - t) + b * t


class Geo:
    def __init__(self, npz):
        z = np.load(npz, allow_pickle=False)
        for k in z.files:
            setattr(self, k, z[k])
        self.groups = [str(g) for g in self.groups]
        # standing-pose vertex normals (area weighted)
        tv = self.corner_vert[self.tri_loops]                       # (T,3) vertex ids
        P = self.stand_co
        fn = np.cross(P[tv[:, 1]] - P[tv[:, 0]], P[tv[:, 2]] - P[tv[:, 0]])
        vn = np.zeros_like(P)
        for k in range(3):
            np.add.at(vn, tv[:, k], fn)
        self.stand_nrm = vn / np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
        self.tri_verts = tv

    def group(self, *names):
        idx = [self.groups.index(n) for n in names if n in self.groups]
        return self.gw[:, idx].sum(1) if idx else np.zeros(len(self.co))


def raster(geo, size):
    """-> tri (size,size) int32 (-1 = empty), bary (size,size,3). Pixel (x, y): x = u*size, y = (1-v)*size."""
    uv = geo.corner_uv[geo.tri_loops]                              # (T,3,2) Blender UV (v up)
    px = uv[..., 0] * size - 0.5
    py = (1 - uv[..., 1]) * size - 0.5
    tri = np.full((size, size), -1, np.int32)
    bary = np.zeros((size, size, 3), np.float32)
    for t in range(len(uv)):
        x0, x1 = int(np.floor(px[t].min())), int(np.ceil(px[t].max()))
        y0, y1 = int(np.floor(py[t].min())), int(np.ceil(py[t].max()))
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, size - 1), min(y1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        ax, ay = px[t, 0], py[t, 0]
        bx, by = px[t, 1], py[t, 1]
        cx, cy = px[t, 2], py[t, 2]
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        w0 = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / den
        w1 = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / den
        w2 = 1 - w0 - w1
        e = -0.02                                                    # tiny overlap: no cracks on shared edges
        m = (w0 >= e) & (w1 >= e) & (w2 >= e)
        if not m.any():
            continue
        tri[Y[m], X[m]] = t
        bary[Y[m], X[m]] = np.stack([w0[m], w1[m], w2[m]], -1)
    return tri, bary


class Texels:
    """Per-texel interpolation of any geometry quantity."""

    def __init__(self, geo, size):
        self.geo, self.size = geo, size
        self.tri, self.bary = raster(geo, size)
        self.mask = self.tri >= 0
        self.t = self.tri[self.mask]
        self.b = self.bary[self.mask].astype(np.float64)
        self.n = len(self.t)

    def vert(self, arr):
        """per-vertex array (V,...) -> per texel."""
        v = self.geo.tri_verts[self.t]                               # (n,3)
        a = arr[v]
        return np.einsum("nk,nk...->n...", self.b, a)

    def corner(self, arr):
        lp = self.geo.tri_loops[self.t]
        return np.einsum("nk,nk...->n...", self.b, arr[lp])

    def tri_attr(self, arr):
        return arr[self.t]

    def image(self, vals, fill=0.0):
        sh = (self.size, self.size) + np.shape(vals)[1:]
        out = np.full(sh, fill, np.float64)
        out[self.mask] = vals
        return out


def fill_gutter(img, mask):
    """Every empty texel takes the colour of the nearest painted texel."""
    if mask.all():
        return img
    _, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    return img[iy, ix]


def downsample(img, f=2):
    h, w = img.shape[:2]
    return img.reshape(h // f, f, w // f, f, *img.shape[2:]).mean((1, 3))


def save_rgb(path, lin_rgb):
    s = (lin2srgb(lin_rgb) * 255 + 0.5).clip(0, 255).astype(np.uint8)
    Image.fromarray(s, "RGB").save(path)


# ------------------------------------------------------------------------------------------ noise
def _hash3(ix, iy, iz, seed=0):
    h = (ix.astype(np.int64) * 73856093) ^ (iy.astype(np.int64) * 19349663) ^ (iz.astype(np.int64) * 83492791) ^ (seed * 2654435761)
    h = (h ^ (h >> 13)) * 1274126177
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF).astype(np.float64) / float(0xFFFFFF)


def value_noise(p, scale, seed=0):
    """Smooth 3D value noise in [0,1]; p (n,3) metres, scale = feature size (m)."""
    q = p / scale
    i = np.floor(q).astype(np.int64)
    f = q - i
    u = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (u[:, 0] if dx else 1 - u[:, 0]) * (u[:, 1] if dy else 1 - u[:, 1]) * (u[:, 2] if dz else 1 - u[:, 2])
                out = out + w * _hash3(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def fbm(p, scale, octaves=4, seed=0):
    s, a, tot, out = scale, 1.0, 0.0, 0.0
    for o in range(octaves):
        out = out + a * value_noise(p, s, seed + o * 17)
        tot += a
        s *= 0.5
        a *= 0.5
    return out / tot


def cells(p, cell, seed=0, jitter=0.85):
    """Nearest jittered feature point: returns (d1, vec_to_centre (n,3), cell_rand (n,), d2)."""
    q = p / cell
    i = np.floor(q).astype(np.int64)
    best = np.full(len(p), 1e9)
    best2 = np.full(len(p), 1e9)
    vec = np.zeros_like(p)
    rnd = np.zeros(len(p))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                cx, cy, cz = i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz
                jx = _hash3(cx, cy, cz, seed + 1)
                jy = _hash3(cx, cy, cz, seed + 2)
                jz = _hash3(cx, cy, cz, seed + 3)
                c = (np.stack([cx, cy, cz], 1) + 0.5 + (np.stack([jx, jy, jz], 1) - 0.5) * jitter) * cell
                v = c - p
                d = np.linalg.norm(v, axis=1)
                better = d < best
                best2 = np.where(better, best, np.minimum(best2, d))
                best = np.where(better, d, best)
                vec[better] = v[better]
                rnd = np.where(better, _hash3(cx, cy, cz, seed + 4), rnd)
    return best, vec, rnd, best2


def _hash1(x):
    return np.modf(np.abs(np.sin(x * 12.9898 + 78.233) * 43758.5453))[0]


C = lambda hx: srgb2lin(hexc(hx))


def body_frame(geo, P):
    """Standing-pose frame: along (to the nose), lateral (to the animal's left, from its midline), height."""
    f = geo.fwd.astype(np.float64)
    up = np.array([0, 0, 1.0])
    left = np.cross(up, f)
    S = geo.stand_co
    mid = np.median(S @ left)
    ground = S[:, 2].min()
    return P @ f, P @ left - mid, P[:, 2] - ground, f, left


def surface(geo, size):
    T = Texels(geo, size)
    P = T.vert(geo.stand_co.astype(np.float64))
    N = T.vert(geo.stand_nrm.astype(np.float64))
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    return T, P, N


def rosettes(pm, N, cell, seed, warp):
    """Broken-ring rosettes (leopard): 3-5 thick crescents around a darker centre. Returns (ring, centre)."""
    q = pm + warp
    d1, vec, rnd, d2 = cells(q, cell, seed, jitter=0.7)
    t1 = np.cross(N, np.array([0, 0, 1.0]))
    bad = np.linalg.norm(t1, axis=1) < 1e-3
    t1[bad] = np.cross(N[bad], np.array([1.0, 0, 0]))
    t1 /= np.maximum(np.linalg.norm(t1, axis=1, keepdims=True), 1e-6)
    t2 = np.cross(N, t1)
    ang = np.arctan2((vec * t2).sum(1), (vec * t1).sum(1))
    R = cell * (0.27 + 0.09 * rnd) * (0.9 + 0.25 * fbm(pm, cell * 0.8, 2, seed + 8))
    lobes = np.floor(2 + 2.99 * _hash1(rnd * 7.3))
    # (fix-3: with a mild phase wobble the 3-5 lobes came out as regular petals -- "spots stamped on like
    # flowers"; a strong noise phase breaks each ring into uneven crescents of different lengths)
    m = 0.5 + 0.5 * np.cos(lobes * ang + rnd * 40 + 7.0 * (fbm(pm, cell * 0.3, 2, seed + 4) - 0.5))
    width = cell * (0.06 + 0.075 * m)
    ring = smoothstep(width, width * 0.6, np.abs(d1 - R)) * smoothstep(0.18, 0.34, m)
    ring *= (rnd > 0.04)
    centre = smoothstep(R * 1.0, R * 0.6, d1) * (rnd > 0.04)
    return ring, centre


def spots(pm, cell, seed, size_frac, warp):
    e1, _, r2, _ = cells(pm + warp, cell, seed)
    rad = cell * (size_frac + 0.08 * r2) * (0.75 + 0.5 * fbm(pm, cell * 0.5, 2, seed))
    return smoothstep(rad, rad * 0.72, e1) * (r2 > 0.12)


# ================================================================================================ leopard
PANTHER_ISLANDS = {          # UV islands of the source panther (ndimage.label order at 1024 and 2048, verified by plotting)
    "pads": [2, 3, 4, 5], "lip": [6], "fangs": [7, 8, 10, 12], "mouth": [9], "eye_a": [11, 13], "eye_b": [14, 15],
}


def paint_leopard(geo, ao_png, size=2048, seed=3):
    T, P, N = surface(geo, size)
    lab, n = ndimage.label(T.mask)
    isl = lab[T.mask]
    al, lat, h, f, left = body_frame(geo, P)
    k = 2.1 / np.ptp(geo.stand_co @ geo.fwd)                        # metres per unit (nose to tail tip = 2.1 m)
    pm, hm = P * k, h * k
    g = lambda *nm: T.vert(geo.group(*nm))
    G = lambda s: [x + "_panthArma" for x in s.split()]
    tail = g(*G("tail1 tail2 tail3 tail4 tail5 TAIL6"))
    headw = g(*G("head jaw"))
    ears = g(*G("ear.L ear.R"))
    legs_low = g(*G("arm.L arm.R knee.L knee.R foot.L foot.R toes.L toes.R"), "finngers.L_panthArma", "fingers.R_panthArma")
    legs_up = g(*G("shoulder.L shoulder.R hip.L hip.R"))
    S = geo.stand_co
    SA = S @ geo.fwd
    head_front = SA[geo.group(*G("head jaw")) > 0.5].max()
    tail_end = SA[geo.group(*G("tail5 TAIL6")) > 0.3].min()
    tail_root = SA[geo.group(*G("tail1")) > 0.5].max()
    tpos = np.clip((tail_root - al) / (tail_root - tail_end), 0, 1)

    back, flank, belly, dark = C("b0722a"), C("d39c4c"), C("efe5d0"), C("17100a")
    lowfreq = fbm(pm, 0.35, 3, seed)
    nz = N[:, 2]
    col = mix(flank, back, smoothstep(0.15, 0.9, nz))
    col = col * (0.9 + 0.2 * lowfreq)[:, None]
    under = smoothstep(-0.35, -0.75, nz) * (1 - tail) * (1 - 0.8 * np.clip(legs_low + legs_up, 0, 1))
    inner = np.clip((legs_low + legs_up) * smoothstep(0.25, 0.7, -np.sign(lat) * (N @ left)), 0, 1) * smoothstep(0.40, 0.22, hm)
    muzzle = headw * smoothstep(head_front - 0.10, head_front - 0.04, al) * smoothstep(0.69, 0.63, h)
    chin = headw * smoothstep(-0.15, -0.6, nz)
    pale = np.clip(np.maximum.reduce([under, inner * 0.55, muzzle, chin]), 0, 1)
    pale = np.clip(pale * (0.8 + 0.4 * fbm(pm, 0.05, 2, seed + 5)), 0, 1)
    col = mix(col, belly * (0.95 + 0.1 * lowfreq)[:, None], pale)
    col = mix(col, belly * 0.92, tail * smoothstep(-0.1, -0.6, nz) * 0.8)

    warp = (np.stack([fbm(pm, 0.11, 2, seed + 9 + i) for i in range(3)], 1) - 0.5) * 0.05
    ring, centre = rosettes(pm, N, 0.072, seed, warp)
    rz = np.clip(1 - tail * smoothstep(0.15, 0.3, tpos) - headw - legs_low * 0.85 - ears, 0, 1) * (1 - smoothstep(0.3, 0.75, pale))
    col = mix(col, col * 0.85 * C("b8702a") / C("d39c4c"), centre * rz * 0.45)
    # small solid spots on the shoulders, haunches and lower flanks between the rosettes
    col = mix(col, dark, spots(pm, 0.04, 31, 0.2, warp * 0.6) * rz * smoothstep(0.55, 0.2, nz + 0.25) * (1 - ring) * (1 - centre))
    col = mix(col, dark, ring * rz)
    for zone, cs, fr, sd in ((headw * (1 - muzzle * 0.7) * (1 - chin), 0.026, 0.26, 21), (legs_low * (1 - inner * 0.5), 0.048, 0.25, 22),
                             (np.clip(pale - 0.35, 0, 1) * (1 - headw) * (1 - tail), 0.09, 0.22, 23),
                             (tail * smoothstep(0.1, 0.25, tpos) * (1 - smoothstep(0.5, 0.62, tpos)), 0.06, 0.27, 24)):
        col = mix(col, dark, spots(pm, cs, sd, fr, warp * 0.5) * zone)
    # tail: broken rings toward the end, black tip
    ringz = tail * smoothstep(0.5, 0.62, tpos) * (1 - smoothstep(-0.2, -0.7, nz) * 0.7)
    phase = np.cos((tpos - 0.6) * 2 * np.pi * 6.0 + 1.2 * (fbm(pm, 0.03, 2, seed + 30) - 0.5))
    col = mix(col, dark, ringz * smoothstep(0.25, 0.6, phase))
    col = mix(col, dark, tail * smoothstep(0.88, 0.94, tpos) * (1 - 0.55 * smoothstep(-0.3, -0.8, nz)))
    # ears: dark backs with the pale central spot, pale fronts
    earback = ears * smoothstep(0.05, -0.35, N @ f)
    col = mix(col, C("1f1712"), earback * 0.95)
    col = mix(col, C("dccbb0"), ears * (1 - earback) * 0.65)
    # nose leather
    nose = headw * smoothstep(head_front - 0.032, head_front - 0.014, al) * smoothstep(0.62, 0.66, h) * smoothstep(0.045, 0.022, np.abs(lat))
    col = mix(col, C("8b6a64"), nose)

    def isl_mask(ids):
        s = np.zeros(T.n, bool)
        for i in ids:
            s |= isl == i
        return s
    for key in ("eye_a", "eye_b"):
        em = isl_mask(PANTHER_ISLANDS[key])
        if not em.any():
            continue
        c0 = P[em].mean(0)
        out = N[em].mean(0)
        out /= np.linalg.norm(out)
        v = P[em] - c0
        dist = np.linalg.norm(v - np.outer(v @ out, out), axis=1)
        x = dist / np.percentile(dist, 98)
        eye = mix(C("b97a18"), C("e2ad44"), smoothstep(0.8, 0.25, x))
        eye = mix(eye, C("080605"), smoothstep(0.32, 0.24, x))
        eye = mix(eye, C("16100b"), smoothstep(0.84, 0.97, x))
        col[em] = eye
    col[isl_mask(PANTHER_ISLANDS["fangs"])] = C("e7dcc4")
    col[isl_mask(PANTHER_ISLANDS["mouth"])] = C("5b2c2a")
    col[isl_mask(PANTHER_ISLANDS["pads"])] = C("2d2421")
    col[isl_mask(PANTHER_ISLANDS["lip"])] = C("221915")
    grain = fbm(pm * np.array([1, 1, 2.5]), 0.012, 2, seed + 40)
    col = col * (0.93 + 0.14 * grain)[:, None]
    return finish(T, col, ao_png, size)


def finish(T, col, ao_png, size, ao_strength=0.5):
    img = fill_gutter(T.image(col), T.mask)
    img = downsample(img, size // 1024)
    if ao_png and Path(ao_png).exists():
        ao = np.asarray(Image.open(ao_png).convert("L").resize((1024, 1024), Image.BILINEAR), np.float64) / 255
        img = img * ((1 - ao_strength) + ao_strength * ao ** 0.8)[..., None]
    return img


# ================================================================================================ lion
# Tiger-atlas islands that are NOT fur (never de-striped), by their pixel centroid at 1024:
TIGER_KEEP = {"mouth": (192, 94), "tongue": (175, 293), "eye": (538, 986), "whiskers": (690, 986),
              "teeth_a": (314, 994), "teeth_b": (435, 993)}
LION_TONES = [("b0823f", "e2bf7f"), ("94672f", "cfa05a"), ("70492a", "b4864c"), ("4f3220", "94683a"), ("2a1b11", "4e3523"), ("4a2f1c", "b88a4a")]


def paint_lion(work, seed=5):
    from build_beasts import LION_RECT
    geo = Geo(work / "lion_geo.npz")
    size = 1024
    T, P, N = surface(geo, size)
    src = np.asarray(Image.open(work / "src" / "tiger_tex.png").convert("RGBA"), np.float64) / 255
    rgb, alpha = src[..., :3], src[..., 3]
    reg = T.image(T.tri_attr(geo.tri_region).astype(np.float64), fill=-1)
    body = T.mask & (reg < 20)
    lab, n = ndimage.label(body)
    keep = np.zeros_like(body)
    cents = ndimage.center_of_mass(body, lab, range(1, n + 1))
    for name, (cx, cy) in TIGER_KEEP.items():
        best = min(range(n), key=lambda i: (cents[i][1] - cx) ** 2 + (cents[i][0] - cy) ** 2)
        if (cents[best][1] - cx) ** 2 + (cents[best][0] - cy) ** 2 < 25 ** 2:
            keep |= lab == best + 1
    fur = body & ~keep
    # --- the tiger's fur grain and soft shading, with the stripes taken out
    lum = np.array([0.2126, 0.7152, 0.0722])
    filled = fill_gutter(rgb, fur)
    Y = filled @ lum
    Yc = ndimage.gaussian_filter(ndimage.grey_closing(Y, footprint=_disk(15)), 4.0)
    stripe = ndimage.binary_dilation(Y < 0.8 * Yc, iterations=2)
    w = (~stripe).astype(np.float64)
    Yf = Y.copy()
    for s in (3, 6, 12, 24):                             # normalised-convolution in-paint of the bands
        est = ndimage.gaussian_filter(Y * w, s) / np.maximum(ndimage.gaussian_filter(w, s), 1e-6)
        hole = stripe & (Yf == Y)
        Yf = np.where(stripe, est, Y) if s == 3 else np.where(stripe & (ndimage.gaussian_filter(w, s) > 0.05), est, Yf)
    low = ndimage.gaussian_filter(Yf, 8.0)
    shade = np.clip(low / np.median(low[fur]), 0.72, 1.18) ** 0.55
    grain = np.where(stripe, 0.0, Y - ndimage.gaussian_filter(Y, 1.6))
    # --- lion coat from the animal's own shape (standing pose): tawny, paler under-parts and muzzle
    al, lat, h, f, left = body_frame(geo, P)
    nz = N[:, 2]
    g = lambda *nm: T.vert(geo.group(*nm))
    head = g("Bip01 Head_06", "Bone01_011")
    S = geo.stand_co
    SA = S @ geo.fwd
    head_front = SA[geo.group("Bip01 Head_06") > 0.5].max()
    legs = g(*[nm for nm in geo.groups if any(k in nm for k in ("Thigh", "Calf", "HorseLink", "Foot", "Toe", "UpperArm", "Forearm", "Hand", "Finger"))])
    tailw = g(*[nm for nm in geo.groups if "Tail" in nm])
    back, tawny, pale = hexc("94652f"), hexc("b8884a"), hexc("dcc49a")
    lowf = fbm(P * 1.25, 0.3, 3, seed)
    coat = mix(tawny, back, smoothstep(0.25, 0.95, nz)) * (0.93 + 0.14 * lowf)[:, None]
    under = smoothstep(-0.3, -0.75, nz) * (1 - tailw)
    inner = np.clip(legs * smoothstep(0.25, 0.7, -np.sign(lat) * (N @ left)), 0, 1)
    muzzle = head * smoothstep(head_front - 0.16, head_front - 0.07, al) * smoothstep(1.22, 1.12, h + S[:, 2].min())
    chin = g("Bone01_011") * 0.9 + head * smoothstep(-0.2, -0.6, nz)
    paleness = np.clip(np.maximum.reduce([under * 0.8, inner * 0.6, muzzle * 0.85, chin]), 0, 1)
    paleness *= 0.85 + 0.3 * fbm(P * 1.25, 0.05, 2, seed + 3)
    col = mix(coat, pale, np.clip(paleness, 0, 1))
    # ear backs black, tail tip dark (the tuft is geometry), the underfur below the mane dark brown
    ears = g("Bip01 Ponytail1_07", "Bip01 Ponytail2_09", "Bip01 Ponytail1Nub_08", "Bip01 Ponytail2Nub_010")
    col = mix(col, hexc("2a211a"), np.clip(ears * smoothstep(0.05, -0.35, N @ f), 0, 1))
    tail_end = SA[geo.group("Bip01 Tail3_044") > 0.5].min()
    col = mix(col, hexc("3a2a1c"), tailw * smoothstep(tail_end + 0.12, tail_end + 0.03, al))
    neckw = g("Bip01 Neck_05") + g("Bip01 Head_06") * smoothstep(0.99, 0.93, al) + g("Bip01 Spine2_04") * smoothstep(0.42, 0.6, al)
    underfur = np.clip(neckw, 0, 1) * smoothstep(0.42, 0.6, al) * (1 - smoothstep(0.95, 1.0, al)) * (1 - g("Bone01_011"))
    col = mix(col, hexc("5a3c22"), underfur * 0.8)
    colimg = T.image(col)
    out = colimg * shade[..., None] + (grain * 1.1)[..., None]
    out = out + np.where(stripe, (T.image(fbm(P * 1.25 * np.array([1, 1, 2.5]), 0.01, 2, seed + 9)) - 0.5) * 0.07, 0.0)[..., None]
    # nose and lips: keep the tiger's own nose leather and mouth line at the muzzle tip
    tipm = T.image(head * smoothstep(head_front - 0.045, head_front - 0.02, al))
    out = mix(out, rgb, np.clip(tipm * 0.9, 0, 1)[..., None])
    out = np.where(fur[..., None], out, rgb)
    out = np.where(keep[..., None], rgb, out)
    out = fill_gutter(out, T.mask)
    # --- mane lock strip: five tones side by side, root (left) dark -> tip (right) light, strands across
    u0, v0, u1, v1 = LION_RECT
    X0, X1, Y0, Y1 = int(u0 * size), int(u1 * size), int(v0 * size), int(v1 * size)
    xs = np.arange(X0, X1)
    ys = np.arange(Y0, Y1)
    XX, YY = np.meshgrid(xs, ys)
    NT = len(LION_TONES)
    tone = np.clip(((XX / size - u0) / (u1 - u0) * NT).astype(int), 0, NT - 1)
    t = ((XX / size - u0) / (u1 - u0) * NT) - tone                     # 0 root .. 1 tip inside a tone
    v = (YY / size - v0) / (v1 - v0)
    # (fix-3, 2026-11-30: five low sines with a wobble along the lock drew WOOD GRAIN -- "a pinecone collar of
    # wood-chip shards", critic. Now hair: hundreds of fine strands across the lock (1D value noise at three
    # strand widths, drifting slightly along it), darker between the clumps, and the last third of each lock
    # frays into separate points through the alpha cut-out, so a lock ends in hair, not in a blade.)
    vv = v + 0.012 * np.sin(t * 5.0 + tone * 1.7)                       # strands drift a little along the lock
    def strand1d(f, sd):
        pq = np.stack([vv.ravel() * f, tone.ravel() * 13.1 + sd, np.zeros(vv.size)], -1)
        return value_noise(pq, 1.0, seed + sd).reshape(XX.shape)
    fine = 0.5 * strand1d(260, 1) + 0.3 * strand1d(130, 2) + 0.2 * strand1d(60, 3)
    clump = strand1d(14, 4)
    lumin = 0.62 + 0.5 * fine + 0.18 * (clump - 0.5)
    lumin *= 0.72 + 0.28 * smoothstep(0.0, 0.35, t)                     # shadowed at the root
    root = np.array([hexc(a) for a, b in LION_TONES])[tone]
    tipc = np.array([hexc(b) for a, b in LION_TONES])[tone]
    strip = mix(root, tipc, smoothstep(0.05, 0.95, t)[..., None]) * lumin[..., None]
    out[Y0:Y1, X0:X1] = strip
    a_out = np.where(fur | keep, alpha, 1.0)
    fray = smoothstep(0.62, 0.97, t)                                    # 0 = solid .. 1 = only the thickest strands
    # (the root two thirds stay solid; tone 5 is the mane's bulk shell, never frayed -- build_beasts maps it there)
    keep_solid = (fray <= 0.001) | (tone == NT - 1)
    a_out[Y0:Y1, X0:X1] = np.where(keep_solid | (fine * 0.85 + 0.25 * clump > 0.2 + 0.5 * fray), 1.0, 0.0)
    a_out = np.where(T.mask, a_out, alpha)
    rgba = np.concatenate([np.clip(out, 0, 1), a_out[..., None]], -1)
    Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), "RGBA").save(work / "lion_base.png")
    Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB").resize((768, 768)).save(work / "lion_base_small.jpg")


def _disk(r):
    y, x = np.mgrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


# ================================================================================================ warhorse
def paint_warhorse(work, size=2048, seed=17):
    """Bay coat with black points (mane, tail, lower legs, ear rims), a white blaze, dark muzzle, slate hooves;
    the tack: red wool saddle cloth with a gold border, brown leather saddle and straps, bronze fittings.
    Source colour regions: 0 coat, 1 mane + tail, 2 inner ear, 3 hooves, 4 face, 5 muzzle, 6 eye, 7 eye light.
    Tack regions: 10 saddle, 11 cloth, 12 border, 13 straps, 14 bronze. Also writes the metal/rough map."""
    geo = Geo(work / "warhorse_geo.npz")
    T, P, N = surface(geo, size)
    reg = T.tri_attr(geo.tri_region)
    al, lat, h, f, left = body_frame(geo, P)
    S = geo.stand_co
    SA = S @ geo.fwd
    k = 2.4 / np.ptp(SA)                                        # metres per unit (nose to buttock ~2.4 m)
    pm = P * k
    nz = N[:, 2]
    g = lambda *nm: T.vert(geo.group(*nm))
    head = g("Head", "Ear1.L", "Ear1.R", "Ear2.L", "Ear2.R", "Ear3.L", "Ear3.R", "Ear4.L", "Ear4.R")
    ears = g("Ear1.L", "Ear1.R", "Ear2.L", "Ear2.R", "Ear3.L", "Ear3.R", "Ear4.L", "Ear4.R")
    hm = h * k                                                   # metres above the ground (standing)
    lowf = fbm(pm, 0.35, 3, seed)
    # ---- bay coat: darker top line, warm flanks, a little dappling on the quarters
    col = mix(C("7a3f1c"), C("4e2410"), smoothstep(0.0, 0.9, nz)) * (0.9 + 0.2 * lowf)[:, None]
    d1, _, r1, _ = cells(pm, 0.09, seed + 3)
    dapple = smoothstep(0.04, 0.02, d1) * (r1 > 0.3) * smoothstep(0.75, 1.0, hm) * smoothstep(-0.4, 0.2, N @ left * np.sign(lat + 1e-6))
    col = mix(col, col * 1.12, dapple * 0.5)
    col = mix(col, C("9a5a2e"), smoothstep(-0.2, -0.7, nz) * 0.35)          # paler belly
    # black points: lower legs, with a soft edge above the knee / hock
    legs = smoothstep(0.62, 0.42, hm + 0.05 * (fbm(pm, 0.05, 2, seed + 5) - 0.5)) * (1 - head)
    col = mix(col, C("1a1410"), legs)
    # ears: black rims and backs, the inner ear stays as the source's lighter colour region
    col = mix(col, C("1d1612"), ears * smoothstep(0.1, -0.3, N @ f) * 0.9)
    # white blaze down the face
    hf = SA[geo.group("Head") > 0.5].max()
    hb = SA[geo.group("Head") > 0.5].min()
    u = np.clip((al - hb) / (hf - hb), 0, 1)                     # 0 poll .. 1 muzzle tip
    front = np.clip((N @ f) * 0.8 + nz * 0.6, 0, 1)
    wid = 0.055 + 0.03 * (1 - u) + 0.012 * (fbm(pm, 0.03, 2, seed + 7) - 0.5) * 2
    blaze = head * (1 - ears) * smoothstep(wid / k, wid / k * 0.7, np.abs(lat)) * smoothstep(0.18, 0.3, u) * smoothstep(0.93, 0.85, u) * smoothstep(0.2, 0.5, front)
    col = mix(col, C("ece6dc"), np.clip(blaze, 0, 1))
    grain = fbm(pm * np.array([1, 1, 2.0]), 0.01, 2, seed + 9)
    col = col * (0.94 + 0.12 * grain)[:, None]
    rough = np.full(T.n, 0.62)
    metal = np.zeros(T.n)
    # ---- source regions
    m = reg == 1                                                  # mane + tail: black hair with strands
    strands = fbm(pm[m] * np.array([6, 6, 0.6]), 0.04, 3, seed + 11)
    col[m] = C("15110e") * (0.75 + 0.6 * strands)[:, None]
    rough[m] = 0.7
    col[reg == 2] = C("6b3d24")
    m = reg == 3
    col[m] = C("3a3431") * (0.85 + 0.3 * fbm(pm[m] * np.array([8, 8, 1]), 0.02, 2, seed + 12))[:, None]
    rough[m] = 0.5
    m = reg == 5
    col[m] = C("2b2421")
    m = reg == 6
    col[m] = C("0f0b09")
    rough[m] = 0.12
    col[reg == 7] = C("cfcac2")
    # ---- tack
    m = reg == 10
    col[m] = C("5c3a21") * (0.85 + 0.3 * fbm(pm[m], 0.008, 2, seed + 20))[:, None]
    rough[m] = 0.5
    m = reg == 11
    weave = 0.5 + 0.25 * np.sin(pm[m, 0] * 900) * np.sin(pm[m, 1] * 900 + pm[m, 2] * 900)
    col[m] = C("8c1b15") * (0.82 + 0.25 * fbm(pm[m], 0.05, 2, seed + 21) + 0.06 * weave)[:, None]
    rough[m] = 0.92
    m = reg == 12
    col[m] = C("c39b45") * (0.85 + 0.3 * fbm(pm[m], 0.006, 2, seed + 22))[:, None]
    rough[m] = 0.55
    metal[m] = 0.35
    m = reg == 13
    col[m] = C("3a2516") * (0.85 + 0.3 * fbm(pm[m], 0.006, 2, seed + 23))[:, None]
    rough[m] = 0.55
    m = reg == 14
    col[m] = C("b8904a") * (0.85 + 0.25 * fbm(pm[m], 0.01, 2, seed + 24))[:, None]
    rough[m] = 0.35
    metal[m] = 1.0
    lin = finish(T, col, work / "warhorse_ao.png", size, ao_strength=0.55)
    save_rgb(work / "warhorse_base.png", lin)
    mr = np.stack([np.ones(T.n), rough, metal], 1)
    mr_img = downsample(fill_gutter(T.image(mr), T.mask), size // 1024)
    Image.fromarray((mr_img * 255 + 0.5).astype(np.uint8), "RGB").resize((512, 512), Image.BILINEAR).save(work / "warhorse_mr.png")
    Image.open(work / "warhorse_base.png").resize((768, 768)).save(work / "warhorse_base_small.jpg")


# ================================================================================================ aurochs
def paint_aurochs(work, size=2048, seed=11):
    """Dark brown-black bull, pale dorsal (eel) stripe, pale mealy muzzle, long pale horns with dark tips.
    Source colour regions (Quaternius cow): 0 coat, 1 horn, 2 eye patch + tail switch, 3 hooves,
    4 eye, 5 nose leather, 6 eye highlight."""
    geo = Geo(work / "aurochs_geo.npz")
    T, P, N = surface(geo, size)
    reg = T.tri_attr(geo.tri_region)
    al, lat, h, f, left = body_frame(geo, P)
    S = geo.stand_co
    SA = S @ geo.fwd
    k = 2.7 / np.ptp(SA)                                         # metres per unit (body incl. head ~2.7 m)
    pm = P * k
    nz = N[:, 2]
    g = lambda *nm: T.vert(geo.group(*nm))
    head = g("Head")
    tail = g("Tail1", "Tail2", "Tail3", "Tail4", "Tail5", "Tail6", "Tail7")
    legs = g(*[n for n in geo.groups if "Leg" in n or n.startswith("FF") or n.startswith("IK")])
    head_front = SA[geo.group("Head") > 0.5].max()
    width = np.ptp(S @ np.cross([0, 0, 1.0], geo.fwd))
    lowf = fbm(pm, 0.4, 3, seed)
    # (fix-3, 2026-11-30: the old coat, 3b2a1d -> 1f160f with a faint grain, rendered as a flat glossy black
    # silhouette next to the textured tiger. Now a deep chestnut-brown hide, near-black along the top line and
    # the forequarters, with hair you can see: long strands lying along the body, curls on the neck and poll.)
    coat = mix(C("6a4329"), C("2b1b11"), smoothstep(-0.15, 0.85, nz)) * (0.84 + 0.32 * lowf)[:, None]
    fore = smoothstep(0.1, 0.45, (al - SA.min()) / np.ptp(SA))
    coat = mix(coat, coat * 0.66, fore * 0.6)
    q = np.stack([al * k, lat * k, h * k], 1)                    # metres: along / across / up
    strands = fbm(q * np.array([0.14, 1.0, 1.0]), 0.012, 3, seed + 4)          # strands lie along the body
    clumps = fbm(q * np.array([0.3, 1.0, 1.0]), 0.05, 2, seed + 5)
    curls = fbm(q, 0.02, 3, seed + 12)
    neck = head * 0.6 + smoothstep(0.62, 0.8, body_al := (al - SA.min()) / np.ptp(SA)) * (1 - head)
    nk = np.clip(neck, 0, 1)
    hair = strands * (1 - nk) + curls * nk
    grain = fbm(pm * np.array([1, 1, 3.0]), 0.015, 2, seed + 4)
    col = coat * (0.7 + 0.42 * hair + 0.16 * (clumps - 0.5))[:, None]
    col = mix(col, C("7a5234"), smoothstep(-0.35, -0.8, nz) * 0.35 * (1 - legs))            # warmer belly
    col = mix(col, C("20160f"), np.clip(legs * smoothstep(0.55, 0.3, h * k), 0, 1) * 0.6)    # dark stockings
    # eel stripe along the spine, withers to tail root
    stripe = smoothstep(0.035 * width, 0.012 * width, np.abs(lat)) * smoothstep(0.55, 0.85, nz) * (1 - head) * (1 - legs)
    stripe *= smoothstep(0.12, 0.2, body_al) * smoothstep(0.62, 0.52, body_al) * (1 - tail)
    stripe *= 0.55 + 0.4 * fbm(pm, 0.08, 2, seed + 6)
    col = mix(col, C("a08561"), np.clip(stripe * 1.15, 0, 1))
    # mealy muzzle (around the mouth, under the nose) and a paler forelock between the horns
    muzzle = head * smoothstep(head_front - 0.42, head_front - 0.22, al) * (1 - smoothstep(0.55, 0.9, nz))
    col = mix(col, C("9c9282"), np.clip(muzzle * (0.75 + 0.3 * fbm(pm, 0.03, 2, seed + 8)), 0, 1))
    forelock = head * smoothstep(0.6, 0.9, nz) * smoothstep(head_front - 1.3, head_front - 1.0, al) * smoothstep(head_front - 0.5, head_front - 0.8, al)
    col = mix(col, C("7d5c3e") * (0.8 + 0.4 * curls)[:, None], forelock * 0.8)
    # regions
    horn = reg == 1
    if horn.any():
        hc = P[horn]
        # distance from the skull: horn texels farthest from the head's mid-plane are the tips
        d = np.abs(lat[horn]) + 0.6 * np.maximum(0, h[horn] - np.percentile(h[horn], 5)) + 0.4 * np.maximum(0, al[horn] - np.percentile(al[horn], 5))
        s = (d - d.min()) / max(np.ptp(d), 1e-6)
        hcol = mix(C("cfc4a6"), C("ece3c9"), smoothstep(0.0, 0.5, s))
        hcol = mix(hcol, C("1e1915"), smoothstep(0.72, 0.9, s))
        ridges = 0.5 + 0.5 * np.sin(s * 70 + 3 * fbm(pm[horn], 0.03, 2, seed + 9))
        col[horn] = hcol * (0.92 + 0.08 * ridges)[:, None]
    col[reg == 3] = C("26211d")
    col[reg == 4] = C("0b0908")
    col[reg == 6] = C("d8d4cc")
    col[reg == 5] = C("2b2522")
    eyepatch = (reg == 2) & (tail < 0.5)
    col[eyepatch] = col[eyepatch] * 0.7
    sw = (reg == 2) & (tail >= 0.5)
    col[sw] = C("17110c") * (0.85 + 0.3 * grain[sw])[:, None]
    lin = finish(T, col, work / "aurochs_ao.png", size, ao_strength=0.55)
    save_rgb(work / "aurochs_base.png", lin)
    Image.open(work / "aurochs_base.png").resize((768, 768)).save(work / "aurochs_base_small.jpg")


# ================================================================================================ tiger
def paint_tiger(work):
    """The tiger keeps its own painted texture (with its alpha: cheek ruff and whisker cards)."""
    from shutil import copyfile
    copyfile(work / "src" / "tiger_tex.png", work / "tiger_base.png")
