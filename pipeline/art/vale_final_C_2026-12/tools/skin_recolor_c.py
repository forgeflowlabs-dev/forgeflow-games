"""Alt-skin recolours of the fighters_C release-candidate models (2026-12-20, final_C). Adapted from the pilot's
tools/skin_recolor.py: same hue-band rules (soft edges, shading kept), plus
  * `where`: a 3D region of the body in the rest pose (metres; +y up, +z = the fighter's front, +x = her left), read from
    build/_geo/<fid>/<material>_xyz.npy (tools/uv_attr.py) so parts that share a colour can differ (yoke vs trousers);
  * `smax`: saturation ceiling; `keep`: a rule that only reserves texels (skin) so later rules leave them alone;
  * `blend`: 0..1 strength (default 1).
Targets follow each skin's catalog description (live catalog 2026.12.2, skins[].desc) - see SKINS[*]["desc"].
usage: python -I skin_recolor_c.py [skin_id ...]          -> build/_skins/<fid>/<skin>/<material>.webp + shots/_tex_<skin>.jpg
       python -I skin_recolor_c.py --debug <skin_id>      -> build/_dbg/<skin>/<material>.webp (magenta = texels each rule takes)"""
import json, sys
from pathlib import Path
import numpy as np, cv2
from PIL import Image
P = Path(__file__).resolve().parent.parent
SK = P / "build" / "_skins"; GEO = P / "build" / "_geo"


sys.path.insert(0, str(Path(__file__).resolve().parent))   # own tools folder (python -I drops it)
from recolor_rules import R, KEEP, box, NOT, OR, AND, ss  # noqa: E402,F401
from skin_defs_c import SKINS, SRC   # noqa: E402  (per-skin rules live in tools/skin_defs_c.py)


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
    out = np.zeros(h.shape + (3,)); done = np.zeros(h.shape, bool)
    for cd, (r, g, b) in zip(conds, rs):
        mm = cd & ~done; out[mm] = np.stack([r[mm], g[mm], b[mm]], -1); done |= mm
    return out + (v - c)[..., None]


def band(h, lo, hi, soft):
    def dist(x, a):
        return np.minimum(np.abs(x - a), 360 - np.abs(x - a))
    inside = (h >= lo) & (h <= hi) if lo <= hi else (h >= lo) | (h <= hi)
    dout = np.minimum(dist(h, lo), dist(h, hi))
    return np.where(inside, 1.0, np.clip(1 - dout / soft, 0, 1))


def apply(img, rules, xyz, debug=False):
    a = np.asarray(img.convert("RGB"), dtype=np.float64) / 255.0
    h, s, v = rgb2hsv(a)
    oh, os_, ov = h.copy(), s.copy(), v.copy()
    taken = np.zeros_like(h); X, Y, Z = xyz[..., 0], xyz[..., 1], xyz[..., 2]
    dbg = a.copy() * 0.35
    PAL = [(1, 0, 1), (0, 1, 1), (1, 1, 0), (0, 1, 0), (1, .5, 0), (.3, .3, 1), (1, .3, .3), (.6, 1, .6), (1, 1, 1), (.6, .3, 1)]
    for i, r in enumerate(rules):
        w = band(h, r["h0"], r["h1"], r["soft"]) * np.clip((s - r["smin"]) / 0.06 + 1, 0, 1) * \
            np.clip((r["smax"] - s) / 0.06 + 1, 0, 1) * \
            np.clip((v - r["vmin"]) / 0.05 + 1, 0, 1) * np.clip((r["vmax"] - v) / 0.05 + 1, 0, 1) * (1 - taken)
        if r["where"] is not None:
            w = w * r["where"](X, Y, Z)
        w = w * r["blend"]
        dbg = dbg + w[..., None] * (np.array(PAL[i % len(PAL)]) - dbg)
        taken = np.clip(taken + w / max(r["blend"], 1e-6), 0, 1)
        if r["keep"]:
            continue
        nh = h if r["to_h"] is None else np.full_like(h, float(r["to_h"]))
        ns = np.clip(s * r["ks"] + r["sadd"], 0, 1); nv = np.clip(v * r["kv"] + r["vadd"], 0, 1)
        dh = ((nh - h + 180) % 360) - 180
        oh = oh + w * dh; os_ = os_ + w * (ns - s); ov = ov + w * (nv - v)
    if debug:
        return Image.fromarray((np.clip(dbg, 0, 1) * 255 + 0.5).astype(np.uint8)), float(taken.mean())
    out = hsv2rgb(oh % 360, np.clip(os_, 0, 1), np.clip(ov, 0, 1))
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)), float(taken.mean())


def run(sid, debug=False):
    cfg = SKINS[sid]; fid = cfg["fighter"]
    od = (P / "build" / "_dbg" / sid) if debug else (SK / fid / sid); od.mkdir(parents=True, exist_ok=True)
    rep = {}; tiles = []
    for mat in SRC[fid].split():
        srcf = SK / fid / "base" / f"{mat}.webp"; src = Image.open(srcf)
        rules = cfg.get(mat, [])
        if not rules:
            continue
        xyz = cv2.resize(np.load(GEO / fid / f"{mat}_xyz.npy"), src.size, interpolation=cv2.INTER_LINEAR)
        out, cov = apply(src, rules, xyz, debug)
        f = od / f"{mat}.webp"
        if debug:
            out.save(f, "WEBP", quality=80)
        else:
            budget = srcf.stat().st_size * 1.03   # same byte budget as the base texture (pilot rule)
            for q in (90, 86, 82, 78, 74, 70, 66, 62, 58, 54, 50):
                out.save(f, "WEBP", quality=q, method=6)
                if f.stat().st_size <= budget:
                    break
            rep[f"{sid}/{mat}"] = {"recoloured_share": round(cov, 3), "bytes": f.stat().st_size, "quality": q, "base_bytes": srcf.stat().st_size}
        tiles += [src.convert("RGB").resize((512, 512)), out.convert("RGB").resize((512, 512))]
    if tiles and not debug:
        W = Image.new("RGB", (512 * len(tiles), 512))
        for i, t in enumerate(tiles): W.paste(t, (i * 512, 0))
        W.save(P / "shots" / f"_tex_{sid}.jpg", quality=85)
    return rep


if __name__ == "__main__":
    a = sys.argv[1:]
    if a and a[0] == "--debug":
        for sid in a[1:]: run(sid, True); print("debug", sid)
    else:
        rep = {}
        for sid in (a or list(SKINS)): rep.update(run(sid))
        print(json.dumps(rep, indent=1))
