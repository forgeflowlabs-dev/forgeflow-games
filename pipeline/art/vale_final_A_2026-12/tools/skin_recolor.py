"""Alt-skin recolours of the NEW fighters_A models (burdam, ervet, hesmi) - vale_final_A 2026-12-19.
Copied from vale_meshy_pilot_2026-12/tools/skin_recolor.py and extended: a rule may be limited to body REGIONS
(UV triangles whose dominant joint starts with one of `joints`, or excluded with `nojoints`; from tools/uv_tris.mjs),
so e.g. Burdam's rust pauldrons can become paper without his leather belts, and Hesmi's face skin is never touched.

Each rule picks texels by hue band (soft edges), saturation floor and value window, optionally inside a region mask,
then moves them to a target hue and scales saturation and value; the texture's own shading and detail are kept.
Earlier rules take priority (a texel is moved at most once in total). UV padding (black) stays.
usage: python -I skin_recolor.py [skin_id ...] -> build/_skins/<fighter>/<skin>/<material>.webp + build/_skins/_preview_<skin>.png"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

P = Path(__file__).resolve().parent.parent
SK = P / "build" / "_skins"


def R(h0, h1, smin, to_h, ks, kv, sadd=0.0, vadd=0.0, vmin=0.0, vmax=1.0, soft=14.0, joints=None, nojoints=None, smax=1.0):
    return dict(h0=h0, h1=h1, smin=smin, smax=smax, vmin=vmin, vmax=vmax, to_h=to_h, ks=ks, sadd=sadd, kv=kv, vadd=vadd,
                soft=soft, joints=joints, nojoints=nojoints)


ARM = ["shoulder", "upper_arm"]          # pauldron region
FACE = ["head", "neck"]
SKINS = {
    # ---------------- Burdam: red quilted coat (h 345-15, s .74), rust-bronze pauldrons + brown leather (h 15-45),
    # tan apron (h 25-45, v > .38), white scored mask (low sat), iron gauntlets/greaves (low sat), grey beard
    "burdam_stillwater": {"fighter": "burdam",
        "desc": "Wet basalt armor with river-glass inlays and rigid reed plates, from the shallows of the Fallen Shaft.",
        "Material_0": [R(340, 12, 0.40, 188, 0.62, 0.92, vadd=0.02, soft=5, nojoints=FACE),        # red coat -> deep river teal (first: the
                       R(140, 215, 0.16, 182, 1.9, 1.55, vadd=0.05, joints=ARM),                   #   coat runs under the shoulder region)
                       R(0, 360, 0.0, 212, 0.22, 0.72, vmax=0.55, joints=ARM),                      # rust pauldrons -> wet basalt
                       R(12, 55, 0.10, 64, 0.85, 0.90, vmin=0.36, nojoints=FACE),                   # tan apron -> muted reed plates
                       R(8, 55, 0.12, 24, 0.55, 0.80, vmax=0.40, nojoints=FACE)],                   # other leather -> dark wet brown
        "prop_cleaver": [R(340, 12, 0.40, 188, 0.62, 0.92, soft=5),                                 # red wrap -> river teal
                         R(0, 360, 0.0, 196, 1.0, 1.0, sadd=0.10, vmin=0.30, smax=0.16)]},         # steel blade -> wet glassy cool
    "burdam_almanac": {"fighter": "burdam",
        "desc": "Pauldrons printed like ruled pages, day-marks down the cleaver's back and a rigid almanac board hung at his belt.",
        "Material_0": [R(340, 12, 0.40, 258, 0.42, 1.12, soft=5, nojoints=FACE),                    # red coat -> ink purple (#4E4466)
                       R(0, 360, 0.0, 42, 0.0, 1.0, sadd=0.16, vadd=0.42, vmax=0.62, joints=ARM),  # pauldrons -> ruled-page cream
                       R(12, 55, 0.10, 40, 0.45, 1.30, vadd=0.06, vmin=0.36, nojoints=FACE)],       # tan apron -> pale almanac board
        "prop_cleaver": [R(340, 12, 0.40, 258, 0.42, 1.12, soft=5),                                 # red wrap -> ink purple
                         R(0, 360, 0.0, 0, 1.0, 0.80, sadd=0.72, vmin=0.72, smax=0.25)]},          # white tally marks -> red day-marks
    # ---------------- Ervet: blued steel (h 200-240), purple quilted cloth (h 260-330), brown leather (h 15-45),
    # pale silver trim (low sat), violet crystal sword (h 255-300 bright)
    "ervet_stillwater": {"fighter": "ervet",
        "desc": "A river-glass blade and wet-stone armor, the colors of the Fallen Shaft shallows.",
        "Material_0": [R(188, 248, 0.10, 175, 0.30, 0.95),                                         # blued steel -> wet grey stone
                       R(250, 340, 0.15, 184, 0.95, 0.85),                                          # purple cloth -> deep river teal
                       R(12, 50, 0.12, 30, 0.70, 0.85)],                                            # leather -> darker wet leather
        "prop_sword": [R(245, 310, 0.10, 178, 0.95, 1.0)]},                                         # violet crystal -> river-glass aqua
    "ervet_lamplit": {"fighter": "ervet",
        "desc": "A smoked lampresin blade and walnut armor. A small lamp cage hangs from the pommel.",
        "Material_0": [R(188, 248, 0.10, 26, 1.05, 0.88),                                          # blued steel -> walnut brown
                       R(250, 340, 0.15, 38, 1.1, 1.05, vmin=0.50),                               # violet visor glow -> lamp amber
                       R(250, 340, 0.15, 6, 1.05, 1.0),                                             # purple cloth -> lamp-warm oxblood
                       R(12, 50, 0.12, 22, 0.9, 0.62),                                              # leather -> deep walnut leather
                       R(0, 360, 0.0, 40, 1.0, 1.0, sadd=0.30, vmin=0.42, smax=0.12)],             # pale steel trim -> brass
        "prop_sword": [R(245, 310, 0.10, 30, 1.45, 0.78),                                          # violet crystal -> smoked amber resin
                       R(0, 360, 0.0, 40, 1.0, 1.0, sadd=0.28, vmin=0.42, smax=0.12)]},            # silver guard -> brass
    # ---------------- Hesmi: olive-green hood/coat (h 45-160), tan wraps (h 15-45, low sat), grey trousers / slate
    # gauntlets (low sat), brown leather straps (h 15-45, darker), dark shards; face skin (head/neck, h 5-40) is protected
    "hesmi_gorgewalk": {"fighter": "hesmi",
        "desc": "Slate shards bound with rigid gorge-rope and iron pins, and slate wraps for the long walk across the Needlespan.",
        "Material_0": [R(45, 170, 0.08, 214, 0.80, 0.95),                                          # green hood/coat -> slate blue-grey
                       R(10, 50, 0.08, 216, 0.35, 0.92, vmin=0.30, nojoints=FACE),                  # tan wraps -> slate wraps
                       R(10, 50, 0.15, 34, 1.25, 1.10, vmax=0.30, nojoints=FACE)]},                 # leather straps -> gorge-rope ochre
    "hesmi_shadeprint": {"fighter": "hesmi",
        "desc": "Ink shards with light-rimmed edges over pale wraps; her shadows fall in deep violet.",
        "Material_0": [R(45, 170, 0.08, 262, 1.25, 0.62),                                          # green hood/coat -> deep violet ink
                       R(10, 50, 0.08, 40, 0.45, 1.45, vadd=0.10, vmin=0.30, nojoints=FACE),       # tan wraps -> pale wraps
                       R(0, 360, 0.0, 255, 1.0, 0.55, sadd=0.18, vmax=0.36, smax=0.14, nojoints=FACE),  # slate gauntlets/trousers -> ink
                       R(10, 50, 0.15, 262, 0.80, 0.70, vmax=0.30, nojoints=FACE)]},                # leather straps -> violet-black
}
SRC = {"burdam": "Material_0 prop_cleaver", "ervet": "Material_0 prop_sword", "hesmi": "Material_0"}


def rgb2hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(-1); mn = a.min(-1); d = mx - mn
    m = d > 1e-6
    rc = np.where(m & (mx == r), ((g - b) / np.where(m, d, 1)) % 6, 0)
    gc = np.where(m & (mx == g) & (mx != r), (b - r) / np.where(m, d, 1) + 2, 0)
    bc = np.where(m & (mx == b) & (mx != r) & (mx != g), (r - g) / np.where(m, d, 1) + 4, 0)
    h = (rc + gc + bc) * 60.0
    s = np.where(mx > 1e-6, d / np.where(mx > 1e-6, mx, 1), 0)
    return h, s, mx


def hsv2rgb(h, s, v):
    c = v * s; hp = (h % 360) / 60.0; x = c * (1 - np.abs(hp % 2 - 1)); z = np.zeros_like(h)
    conds = [(hp < 1), (hp < 2), (hp < 3), (hp < 4), (hp < 5), (hp >= 5)]
    rs = [(c, x, z), (x, c, z), (z, c, x), (z, x, c), (x, z, c), (c, z, x)]
    out = np.zeros(h.shape + (3,))
    done = np.zeros(h.shape, bool)
    for cd, (r, g, b) in zip(conds, rs):
        mm = cd & ~done
        out[mm] = np.stack([r[mm], g[mm], b[mm]], -1); done |= mm
    return out + (v - c)[..., None]


def band(h, lo, hi, soft):
    if lo == 0 and hi == 360:
        return np.ones_like(h)
    def dist(x, a):
        return np.minimum(np.abs(x - a), 360 - np.abs(x - a))
    inside = (h >= lo) & (h <= hi) if lo <= hi else (h >= lo) | (h <= hi)
    dout = np.minimum(dist(h, lo), dist(h, hi))
    return np.where(inside, 1.0, np.clip(1 - dout / soft, 0, 1))


_MASKS = {}


def region(fid, mat, size, joints, neg):
    key = (fid, mat, size, tuple(joints))
    if key not in _MASKS:
        T = json.load(open(SK / fid / "uv_tris.json"))[mat]
        m = Image.new("L", size, 0); d = ImageDraw.Draw(m); W, H = size
        for r in T:
            if any(r[6].startswith(j) for j in joints):
                d.polygon([(r[0] * W, r[1] * H), (r[2] * W, r[3] * H), (r[4] * W, r[5] * H)], fill=255)
        m = m.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(2))
        _MASKS[key] = np.asarray(m, dtype=np.float64) / 255.0
    return 1 - _MASKS[key] if neg else _MASKS[key]


def apply(img, rules, fid=None, mat=None):
    a = np.asarray(img.convert("RGB"), dtype=np.float64) / 255.0
    h, s, v = rgb2hsv(a)
    oh, os_, ov = h.copy(), s.copy(), v.copy()
    taken = np.zeros_like(h)
    for r in rules:
        w = band(h, r["h0"], r["h1"], r["soft"]) * np.clip((s - r["smin"]) / 0.06 + 1, 0, 1) * \
            np.clip((r["smax"] - s) / 0.04 + 1, 0, 1) * \
            np.clip((v - r["vmin"]) / 0.05 + 1, 0, 1) * np.clip((r["vmax"] - v) / 0.05 + 1, 0, 1)
        w = w * (v > 0.025)                                                     # UV padding stays black
        if r["joints"]:
            w = w * region(fid, mat, img.size, r["joints"], False)
        if r["nojoints"]:
            w = w * region(fid, mat, img.size, r["nojoints"], True)
        w = w * (1 - taken)
        nh = h if r["to_h"] is None else np.full_like(h, float(r["to_h"]))
        ns = np.clip(s * r["ks"] + r["sadd"], 0, 1); nv = np.clip(v * r["kv"] + r["vadd"], 0, 1)
        dh = ((nh - h + 180) % 360) - 180
        oh = oh + w * dh; os_ = os_ + w * (ns - s); ov = ov + w * (nv - v)
        taken = np.clip(taken + w, 0, 1)
    out = hsv2rgb(oh % 360, np.clip(os_, 0, 1), np.clip(ov, 0, 1))
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)), float(taken[v > 0.025].mean())


if __name__ == "__main__":
    want = sys.argv[1:] or list(SKINS)
    rep = {}
    for sid in want:
        cfg = SKINS[sid]; fid = cfg["fighter"]; od = SK / fid / sid; od.mkdir(parents=True, exist_ok=True)
        tiles = []
        for mat in SRC[fid].split():
            src = Image.open(SK / fid / "base" / f"{mat}.webp")
            rules = cfg.get(mat, [])
            if not rules:
                (od / f"{mat}.webp").unlink(missing_ok=True)
                continue
            out, cov = apply(src, rules, fid, mat)
            # same byte budget as the base texture: the highest WebP quality whose file is <= 1.03 x the base file
            budget = (SK / fid / "base" / f"{mat}.webp").stat().st_size * 1.03
            for q in (90, 86, 82, 78, 74, 70, 66, 62, 58, 54, 50):
                out.save(od / f"{mat}.webp", "WEBP", quality=q, method=6)
                if (od / f"{mat}.webp").stat().st_size <= budget:
                    break
            rep[f"{sid}/{mat}"] = {"recoloured_share": round(cov, 3), "bytes": (od / f"{mat}.webp").stat().st_size, "quality": q,
                                   "base_bytes": (SK / fid / "base" / f"{mat}.webp").stat().st_size}
            tiles += [src.resize((512, 512)), out.resize((512, 512))]
        if tiles:
            W = Image.new("RGB", (512 * len(tiles), 512))
            for i, t in enumerate(tiles): W.paste(t.convert("RGB"), (i * 512, 0))
            W.save(SK / f"_preview_{sid}.png")
    print(json.dumps(rep, indent=1))
