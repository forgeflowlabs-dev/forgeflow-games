"""Alt-skin recolours of the NEW models' base-colour textures (2026-12-17, owner: every look uses the new model; the alt
skins are hue / palette shifts of its texture matching each live skin's look). Targets were read from the live skins
rendered next to their live base (shots/skinref_panel.png, tools/skin_refs.py) and from each skin's catalog description.

Each rule picks texels by hue band (soft edges, so no seams) and a saturation floor, then moves them to a target hue and
scales saturation and value; the texture's own shading and detail (relative value) are kept. UV padding (black) stays.
usage: python -I skin_recolor.py [skin_id ...] -> build/_skins/<fighter>/<skin>/<material>.webp + _preview_<skin>.png"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image

P = Path(__file__).resolve().parent.parent
SK = P / "build" / "_skins"

# rule: (hue_lo, hue_hi, sat_min, val_min, val_max) -> (target hue | None = keep, sat scale, sat add, val scale, val add)
# hues in degrees. "any" matches every texel with sat >= sat_min and val in range (used for wood, leather etc.)
def R(h0, h1, smin, to_h, ks, kv, sadd=0.0, vadd=0.0, vmin=0.0, vmax=1.0, soft=14.0):
    return dict(h0=h0, h1=h1, smin=smin, vmin=vmin, vmax=vmax, to_h=to_h, ks=ks, sadd=sadd, kv=kv, vadd=vadd, soft=soft)

SKINS = {
    # Ardit: blue steel (h ~205-225), cream cloth (low sat, high v), brown leather (h 20-40), dark steel (low v)
    "ardit_chalkline": {"fighter": "ardit", "desc": "ink-gray steel, chalk-white cloth and frame, the glass clear",
        "Material_0": [R(185, 250, 0.12, None, 0.18, 0.72),                 # blue steel -> ink gray
                       R(15, 50, 0.20, 30, 0.35, 0.70, vmax=0.45)],          # leather -> dark gray-brown (vmax keeps the skin)
        "prop_pavise": [R(20, 60, 0.18, 40, 0.10, 1.35, vadd=0.06, vmax=0.95)],   # gilt frame -> chalk (glass hue untouched)
        "prop_spear": []},
    "ardit_first_bell": {"fighter": "ardit", "desc": "pale dial-stone armour, dark greaves",
        "Material_0": [R(185, 250, 0.12, 38, 0.45, 1.55, vadd=0.10, vmax=0.95),     # blue steel -> pale dial-stone
                       R(15, 50, 0.20, 220, 0.20, 0.55, vmax=0.45)],                # leather -> dark slate (vmax keeps the skin)
        "prop_pavise": [R(20, 60, 0.18, 38, 0.35, 1.25, vadd=0.05)],               # gilt frame -> pale stone
        "prop_spear": []},
    # Dunsom: lavender robe (h ~240-275), dark brown (h 20-40, low v), cream/tan
    "dunsom_highrim": {"fighter": "dunsom", "desc": "pale wind-carved sandstone, bleached walnut crook",
        "Material_0.001": [R(250, 335, 0.07, 36, 2.2, 1.08, sadd=0.04),            # lavender robe (measured h 288-318) -> sandstone
                           R(15, 50, 0.15, 36, 0.55, 1.45, vadd=0.06, vmax=0.55)], # dark brown -> lighter sand-brown
        "lampstaff": [R(15, 50, 0.15, 38, 0.35, 1.55, vadd=0.10, vmax=0.60)]},     # walnut wood -> bleached (brass stays)
    "dunsom_almanac": {"fighter": "dunsom", "desc": "hood of printed day-tables (blue-lavender, cream), ink-black crook",
        "Material_0.001": [R(250, 335, 0.07, 226, 2.4, 0.95, sadd=0.04),           # lavender robe -> almanac blue
                           R(15, 50, 0.15, 40, 0.30, 1.70, vadd=0.18, vmax=0.55)], # dark brown -> cream paper
        "lampstaff": [R(15, 50, 0.15, 30, 0.25, 0.30, vmax=0.60)]},                # wood -> ink black (brass stays)
    # Lisvel: teal (h ~170-200), brown leather, cream, wooden bow
    "lisvel_gorgewalk": {"fighter": "lisvel", "desc": "slate-gray limbs, gorge-rope, iron-pinned quiver",
        "Material_0": [R(160, 205, 0.12, 212, 0.20, 1.45, vadd=0.04)],             # teal -> pale gorge-stone gray
        "prop_bow": [R(15, 55, 0.12, 215, 0.12, 0.78)]},                             # wood limbs -> slate gray
    "lisvel_almanac": {"fighter": "lisvel", "desc": "parchment-printed limbs and ink fletching",
        "Material_0": [R(160, 205, 0.12, 40, 0.38, 1.85, vadd=0.12),             # teal hood / tunic -> parchment
                       R(15, 50, 0.20, 266, 0.85, 0.85, vmax=0.45)],              # leather -> ink purple (vmax keeps the skin)
        "prop_bow": [R(15, 55, 0.12, 42, 0.45, 1.30, vadd=0.06, vmax=0.95)]},       # wood limbs -> parchment
}
SRC = {"ardit": "Material_0 prop_spear prop_pavise", "dunsom": "Material_0.001 lampstaff", "lisvel": "Material_0 prop_bow"}


def rgb2hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(-1); mn = a.min(-1); d = mx - mn
    h = np.zeros_like(mx)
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
    """1 inside [lo, hi] (degrees), falling to 0 over `soft` degrees outside"""
    def dist(x, a):
        return np.minimum(np.abs(x - a), 360 - np.abs(x - a))
    inside = (h >= lo) & (h <= hi) if lo <= hi else (h >= lo) | (h <= hi)
    dout = np.minimum(dist(h, lo), dist(h, hi))
    return np.where(inside, 1.0, np.clip(1 - dout / soft, 0, 1))


def apply(img, rules):
    a = np.asarray(img.convert("RGB"), dtype=np.float64) / 255.0
    h, s, v = rgb2hsv(a)
    oh, os_, ov = h.copy(), s.copy(), v.copy()
    taken = np.zeros_like(h)
    for r in rules:
        w = band(h, r["h0"], r["h1"], r["soft"]) * np.clip((s - r["smin"]) / 0.06 + 1, 0, 1) * \
            np.clip((v - r["vmin"]) / 0.05 + 1, 0, 1) * np.clip((r["vmax"] - v) / 0.05 + 1, 0, 1) * (1 - taken)
        nh = h if r["to_h"] is None else np.full_like(h, float(r["to_h"]))
        ns = np.clip(s * r["ks"] + r["sadd"], 0, 1); nv = np.clip(v * r["kv"] + r["vadd"], 0, 1)
        # hue blend along the short way round
        dh = ((nh - h + 180) % 360) - 180
        oh = oh + w * dh; os_ = os_ + w * (ns - s); ov = ov + w * (nv - v)
        taken = np.clip(taken + w, 0, 1)
    out = hsv2rgb(oh % 360, np.clip(os_, 0, 1), np.clip(ov, 0, 1))
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)), float(taken.mean())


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
                continue
            out, cov = apply(src, rules)
            # same byte budget as the base texture: the highest WebP quality whose file is <= 1.03 x the base file
            budget = (SK / fid / "base" / f"{mat}.webp").stat().st_size * 1.03
            for q in (90, 86, 82, 78, 74, 70, 66, 62, 58, 54, 50):
                out.save(od / f"{mat}.webp", "WEBP", quality=q, method=6)
                if (od / f"{mat}.webp").stat().st_size <= budget:
                    break
            rep[f"{sid}/{mat}"] = {"recoloured_share": round(cov, 3), "bytes": (od / f"{mat}.webp").stat().st_size, "quality": q, "base_bytes": (SK / fid / "base" / f"{mat}.webp").stat().st_size}
            tiles += [src.resize((512, 512)), out.resize((512, 512))]
        if tiles:
            W = Image.new("RGB", (512 * len(tiles), 512))
            for i, t in enumerate(tiles): W.paste(t.convert("RGB"), (i * 512, 0))
            W.save(SK / f"_preview_{sid}.png")
    print(json.dumps(rep, indent=1))
