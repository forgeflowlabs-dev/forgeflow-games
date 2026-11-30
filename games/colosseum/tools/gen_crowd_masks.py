#!/usr/bin/env python3
"""Cloth masks for the crowd impostor bake -> runtime/data/crowd_masks.js

WHY (2026-11-30 critic pass): the seated crowd read as one mustard-and-khaki
grid because the runtime cloth recolour guessed "skin" from hue alone, and the
two seated garments (a saffron stola, a beige tunic) are skin-coloured by that
test. The recolour moved the mean frame colour by < 0.3/255. The fix is to
KNOW which texels are cloth: each Meshy civilian has one material and one
texture, so the classes are painted per texel here, offline, from the texel's
colour AND the 3D position of the triangle it belongs to (the bench baked
under two of the seated people is told apart from a beige tunic by where it
is, not by its colour).

Classes per texel:
  0 keep        skin, hair, face, sandals, belts — never recoloured
  1 primary     the main garment (stola, tunic, toga, robe)
  2 secondary   the second garment (chemise sleeves, the senator's clavus,
                the waved cloth)
  3 remove      the stone bench under a seated model: the cavea steps are the
                seat; a second, floating bench behind every person was noise

Output: a run-length-encoded 512x512 class map per model (base64) plus the
mean linear luminance and colour of each garment, so the bake can store cloth
as a normalised fold shade and the runtime can paint any colour over it at the
garment's own brightness (including the original colour: "keep own" is just
that colour as the tint).

usage:
  python tools/gen_crowd_masks.py [--preview DIR]
(runs Blender headless once per model to read the Draco geometry)
"""
import base64
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

HERE = Path(__file__).resolve().parent
GAME = HERE.parent
CROWD = GAME / "assets" / "crowd"
OUT = GAME / "runtime" / "data" / "crowd_masks.js"
BLENDER = r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"
RES = 1024          # classification resolution
OUT_RES = 512       # shipped class map

FILES = ["plebs_m1", "matron_f1", "senator_m1", "plebs_m2_cheer", "woman_f2_cheer", "youth_m3_cheer"]


def glb_texture(path):
    import io
    import struct
    b = path.read_bytes()
    jl = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack("<I", b[off:off + 4])[0]
    binc = b[off + 8:off + 8 + bl]
    im = j["images"][0]
    bv = j["bufferViews"][im["bufferView"]]
    o = bv.get("byteOffset", 0)
    return Image.open(io.BytesIO(binc[o:o + bv["byteLength"]])).convert("RGB")


def hsv(rgb):
    """rgb float 0..1 sRGB (N,3) -> h deg, s, v"""
    mx = rgb.max(1)
    mn = rgb.min(1)
    d = mx - mn
    s = np.where(mx > 1e-4, d / np.maximum(mx, 1e-4), 0)
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    dd = np.maximum(d, 1e-5)
    h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) * 60
    return h, s, mx


def hue_in(h, a, b):
    return (h >= a) & (h <= b) if a <= b else (h >= a) | (h <= b)


def skinlike(h, s, v):
    return hue_in(h, 0, 38) & (s > 0.18) & (s < 0.62) & (v > 0.28)


# Rules: (h, s, v, x, y, z) arrays -> class array. Model space is the GLB's own
# normalised box: y -0.5 (feet) .. 0.5 (head top), +z = the way they face.
def rule_plebs_m1(h, s, v, x, y, z):
    c = np.zeros(h.shape, np.uint8)
    head = y > 0.30
    # The bench's seat slab runs 0.1 m in front of the hips; its stone is
    # light and grey, the shins in front are skin or dark wrappings.
    grey = (s < 0.3) & (v > 0.45)
    bench = ((y < -0.125) & (z < -0.005)) | ((np.abs(x) > 0.17) & (y < -0.06) & grey)         | ((y < -0.11) & (z < 0.06) & grey)
    # Measured on the model: tunic hue 28-35 deg, sat 0.17-0.26; skin (hands,
    # forearms, face) hue 14-19 deg, sat 0.43-0.50. Hue separates them.
    tunic = (((h >= 23) & (h <= 60) & (s < 0.37)) | (s < 0.17)) & (v > 0.42)
    c[tunic & ~head] = 1
    c[bench] = 3
    return c


def rule_matron_f1(h, s, v, x, y, z):
    c = np.zeros(h.shape, np.uint8)
    head = y > 0.335
    stola = hue_in(h, 32, 62) & (s > 0.33) & (v > 0.35)
    chemise = (s < 0.2) & (v > 0.62) & (y > -0.08) & (y < 0.34)
    bench = (((y < -0.105) & (s < 0.3)) | ((y < -0.085) & (z < 0.1) & (s < 0.3) & (v > 0.45))) & ~stola         & ~((y < -0.43) & (z > 0.04))
    c[(stola) & ~head] = 1
    c[chemise & ~head] = 2
    c[bench] = 3
    return c


def rule_senator_m1(h, s, v, x, y, z):
    c = np.zeros(h.shape, np.uint8)
    head = y > 0.355
    toga = (s < 0.2) & (v > 0.6)
    clavus = hue_in(h, 250, 320) & (s > 0.25)
    c[toga & ~head] = 1
    c[clavus & ~head] = 2
    return c


def rule_plebs_m2_cheer(h, s, v, x, y, z):
    c = np.zeros(h.shape, np.uint8)
    head = y > 0.27
    red = hue_in(h, 340, 14) & (s > 0.45) & (v > 0.18)
    c[red & ~head] = 1
    return c


def rule_woman_f2_cheer(h, s, v, x, y, z):
    c = np.zeros(h.shape, np.uint8)
    blue = hue_in(h, 185, 245) & (s > 0.25)
    cloth = (s < 0.16) & (v > 0.72)
    c[blue] = 1
    c[cloth] = 2
    return c


def rule_youth_m3_cheer(h, s, v, x, y, z):
    c = np.zeros(h.shape, np.uint8)
    head = y > 0.33
    green = hue_in(h, 85, 175) & (s > 0.22)
    c[green & ~head] = 1
    return c


RULES = {k: globals()["rule_" + k] for k in FILES}


def dump(glb, tmp):
    out = Path(tmp) / (glb.stem + ".npz")
    subprocess.run([BLENDER, "--background", "--python", str(HERE / "crowd_mask_dump.py"), "--", str(glb), str(out)],
                   check=True, capture_output=True)
    return np.load(out)


def classify(name, tmp, preview=None):
    glb = CROWD / f"{name}.glb"
    d = dump(glb, tmp)
    co, tri, uv = d["co"], d["tri"], d["uv"]
    tex = glb_texture(glb).resize((RES, RES), Image.BILINEAR)
    T = np.asarray(tex).astype(np.float32) / 255.0
    # triangle id per texel (1-based; 0 = not covered)
    idimg = Image.new("I", (RES, RES), 0)
    dr = ImageDraw.Draw(idimg)
    for i, t in enumerate(uv):
        pts = [(float(p[0]) * RES, float(p[1]) * RES) for p in t]
        dr.polygon(pts, fill=i + 1)
    ids = np.asarray(idimg).astype(np.int64)
    cov = ids > 0
    cent = co[tri].mean(1)
    flat = T.reshape(-1, 3)
    h, s, v = hsv(flat)
    pid = np.maximum(ids.reshape(-1) - 1, 0)
    x, y, z = cent[pid, 0], cent[pid, 1], cent[pid, 2]
    cls = RULES[name](h, s, v, x, y, z).reshape(RES, RES)
    cls[~cov] = 0
    # Fill uncovered texels from the nearest covered one, so bilinear and
    # mipmap fetches at island borders never pull in a wrong class.
    _, (iy, ix) = ndimage.distance_transform_edt(~cov, return_indices=True)
    cls = cls[iy, ix]
    # Despeckle: a 3x3 majority keeps single stray texels (jpeg-ish noise in
    # the Meshy texture) from flickering between cloth and skin.
    onehot = np.stack([(cls == k).astype(np.float32) for k in range(4)])
    sm = np.stack([ndimage.uniform_filter(o, 3) for o in onehot])
    cls = sm.argmax(0).astype(np.uint8)
    # garment statistics (linear)
    lin = np.where(T <= 0.04045, T / 12.92, ((T + 0.055) / 1.055) ** 2.4)
    stats = {}
    for k in (1, 2):
        m = (cls == k) & cov
        if m.sum() < 50:
            continue
        cc = lin[m]
        L = cc @ np.array([0.2126, 0.7152, 0.0722])
        stats[k] = {"L": float(np.median(L)), "rgb": [round(float(a), 4) for a in np.median(cc, 0)],
                    "frac": round(float(m.sum() / cov.sum()), 3)}
    small = cls[::RES // OUT_RES, ::RES // OUT_RES]
    if preview:
        pal = np.array([[0, 0, 0], [255, 60, 200], [60, 220, 255], [255, 255, 0]], np.uint8)
        ov = (np.asarray(tex).astype(np.float32) * 0.45 + pal[cls].astype(np.float32) * 0.55).astype(np.uint8)
        Image.fromarray(ov).resize((512, 512)).save(Path(preview) / f"mask_{name}.png")
        # 3D scatter (front + side) coloured by class
        img = Image.new("RGB", (600, 600), (30, 30, 40))
        dd = ImageDraw.Draw(img)
        tc = (uv.mean(1) * RES).astype(int).clip(0, RES - 1)
        tcls = cls[tc[:, 1], tc[:, 0]]
        tcol = (T[tc[:, 1], tc[:, 0]] * 255).astype(int)
        for view in (0, 1):
            order = np.argsort(cent[:, 2] if view == 0 else -cent[:, 0])
            for i in order:
                hh = cent[i, 0] if view == 0 else cent[i, 2]
                X = view * 300 + 150 + hh * 280
                Y = 300 - cent[i, 1] * 560
                col = tuple(int(a) for a in (pal[tcls[i]] if tcls[i] else tcol[i]))
                dd.rectangle([X - 1, Y - 1, X + 1, Y + 1], fill=col)
        img.save(Path(preview) / f"mask3d_{name}.png")
    return small, stats


def rle(a):
    flat = a.reshape(-1)
    out = bytearray()
    i, n = 0, len(flat)
    while i < n:
        val = flat[i]
        j = i
        while j < n and flat[j] == val and j - i < 255:
            j += 1
        out += bytes([int(val), j - i])
        i = j
    return base64.b64encode(bytes(out)).decode()


def main():
    preview = None
    if "--preview" in sys.argv:
        preview = sys.argv[sys.argv.index("--preview") + 1]
        Path(preview).mkdir(parents=True, exist_ok=True)
    data = {}
    with tempfile.TemporaryDirectory() as tmp:
        for name in FILES:
            small, stats = classify(name, tmp, preview)
            data[name] = {"rle": rle(small), "stats": stats}
            print(name, {k: (v["L"], v["frac"]) for k, v in stats.items()}, "rle", len(data[name]["rle"]))
    lines = [
        "// GENERATED by tools/gen_crowd_masks.py — do not edit by hand.",
        "// Per-texel garment classes for the crowd civilians (assets/crowd/*.glb),",
        f"// {OUT_RES}x{OUT_RES}, run-length encoded (value, count) bytes in base64, rows top-down",
        "// in glTF UV order. Classes: 0 keep, 1 primary garment, 2 secondary, 3 remove",
        "// (the baked bench). stats[k] = garment k's median linear luminance and colour.",
        f"export const MASK_RES = {OUT_RES};",
        "export const CROWD_MASKS = {",
    ]
    for name in FILES:
        d = data[name]
        st = {str(k): {"L": round(v["L"], 4), "rgb": v["rgb"]} for k, v in d["stats"].items()}
        lines.append(f'  {name}: {{ stats: {json.dumps(st)},\n    rle: "{d["rle"]}" }},')
    lines.append("};")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("wrote", OUT, OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
