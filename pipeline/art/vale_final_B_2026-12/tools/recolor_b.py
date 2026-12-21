"""Alt-skin recolours of the NEW Sukri / Ilsheta / Marund base-colour textures (vale_final_B, 2026-12-20).
Built on the pilot's skin_recolor.py (hue band + saturation floor -> target hue, saturation / value scale; the texture's own
shading kept). Added here: rules can be gated by body region from UV-space rest-pose maps (tools/texmap.py):
  hg=(lo, hi)  body height band (0 feet .. 1 top of the body), soft 0.02
  bone / nobone = regex on the dominant bone name
and a per-fighter PROTECT mask (skin of face and hands, beard) that no rule may move.
usage: python -I recolor_b.py <skin_id ...> [--debug]
  -> work/skins/<skin>/<material>.webp (+ work/skins/_preview_<skin>.png); --debug paints each rule's mask in a flat colour
     (protect = magenta) into work/skins/<skin>_debug/<material>.webp so a render shows exactly what each rule moves."""
import json, re, sys
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from skin_recolor import rgb2hsv, hsv2rgb, band

P = Path(__file__).resolve().parent.parent
TEX = P / "work" / "tex"; OUT = P / "work" / "skins"


def R(h0, h1, smin, to_h, ks, kv, sadd=0.0, vadd=0.0, vmin=0.0, vmax=1.0, soft=10.0, smax=1.0, hg=None, bone=None, nobone=None, tag="", **gate):
    return dict(h0=h0, h1=h1, smin=smin, smax=smax, vmin=vmin, vmax=vmax, to_h=to_h, ks=ks, sadd=sadd, kv=kv, vadd=vadd, soft=soft,
                hg=hg, bone=bone, nobone=nobone, tag=tag, **gate)


# skin / beard protection per fighter: (hue lo, hue hi, sat lo, sat hi, val lo, val hi, bone regex or None, height band or None)
PROTECT = {
    # measured per bone (2026-12-20): Sukri skin hue ~23-28 s .45-.52 (coat hue 12 s .77); Ilsheta skin hue ~20 s .39 v .83;
    # Marund skin hue ~21-24 s .59 v .58 (jacket hue 18 s .86, dome hue 30-31)
    "sukri": [(19, 40, 0.25, 0.66, 0.15, 0.80, r"^(head|neck|x_aux0(27|28|42))$", None),                               # face, ears, neck
              (19, 40, 0.25, 0.66, 0.15, 0.80, r"^(hand\.|x_(thumb|index|middle|ring|pinky))", None)],               # hands
    "ilsheta": [(10, 28, 0.20, 0.56, 0.58, 1.0, r"^head$", None),   # neck bone = scarf/collar only (no bare skin)
                (10, 28, 0.20, 0.56, 0.58, 1.0, r"^(hand\.|x_(thumb|index|middle|ring|pinky))", None)],
    "marund": [(12, 26, 0.38, 0.72, 0.38, 1.0, r"^(head|neck)$", (0.60, 0.745), {"xabs": 0.075, "zmin": 0.0}),     # face (under the dome)
               (0, 360, 0.0, 0.44, 0.34, 1.0, r"^(head|neck|chest|spine|x_spinemid)$", (0.42, 0.735), {"xabs": 0.10, "zmin": 0.0}),
               (0, 360, 0.0, 0.36, 0.45, 1.0, r"^head$", (0.70, 0.765), {"xabs": 0.075, "zmin": 0.0}),                    # eyebrows  # white beard + its shadows
               (16, 29, 0.38, 0.72, 0.30, 1.0, r"^(hand\.|x_(thumb|index|middle|ring|pinky))", None)],
}

SKINS = {
    # ---------------- SUKRI (base: rust-red hooded coat h 8-14 s .8, navy tunic h 217, ochre sash h 32 s .76, cream wraps h 34 s .2,
    #                         brown leather/boots h 16-31 low v, walnut staff h 28) ----------------
    "sukri_stillwater": {"fighter": "sukri",
        "desc": "Wet-stone wraps and a river-glass cup, with rigid reed plates on the hood, the colors of the Fallen Shaft shallows.",
        "Material_0": [R(355, 20, 0.45, 196, 0.42, 1.05, vadd=0.04, nobone=r"^(foot|toe)", tag="coat -> wet-stone teal-gray"),
                       R(200, 235, 0.30, 178, 0.9, 1.25, vadd=0.04, tag="navy tunic -> deep river teal"),
                       R(26, 40, 0.55, 78, 0.55, 0.95, vmin=0.45, tag="ochre sash -> reed green"),
                       R(25, 45, 0.08, 165, 0.75, 1.0, smax=0.32, vmin=0.6, tag="cream wraps -> pale sea-green")],
        "prop_staff": [R(15, 45, 0.15, 40, 0.30, 1.45, vadd=0.06, vmax=0.62, tag="walnut -> bleached driftwood"),
                       R(30, 50, 0.30, 172, 0.55, 1.0, vmin=0.6, tag="cup glow -> river-glass")]},
    "sukri_shadeprint": {"fighter": "sukri",
        "desc": "Ink wraps with light rims and a pale hood, printed in ink and light. The cup holds violet light.",
        "Material_0": [R(355, 20, 0.45, 258, 0.30, 1.85, vadd=0.10, bone=r"^(x_aux02[78]|x_aux042|head|neck)$", tag="hood -> pale lavender"),
                       R(355, 20, 0.45, 252, 0.40, 0.42, tag="coat -> ink"),
                       R(200, 235, 0.30, 262, 0.55, 0.75, tag="tunic -> ink violet"),
                       R(26, 40, 0.55, 255, 0.22, 1.25, vmin=0.45, tag="sash -> light rim"),
                       R(25, 45, 0.08, 255, 0.45, 1.05, smax=0.32, vmin=0.6, tag="wraps -> light lavender-white"),
                       R(10, 40, 0.30, 250, 0.35, 0.55, vmax=0.32, nobone=r"^(head|neck)$", tag="leather -> ink")],
        "prop_staff": [R(15, 45, 0.15, 250, 0.20, 0.45, vmax=0.62, tag="staff -> ink"),
                       R(30, 50, 0.30, 272, 0.75, 1.0, vmin=0.6, tag="cup glow -> violet")]},
    # ---------------- ILSHETA (base: cream coat h 32 s .18, green hood h 62-91, red scarf h 9, blue tunic/legs h 204-220,
    #                           light-blue stripes h 204 v .6, brown leather h 25, brass lantern h 34) ----------------
    "ilsheta_stillwater": {"fighter": "ilsheta",
        "desc": "A sea-glass lamp and a wet-stone mantle, with reed plates ringing the visor, from the shallows of the Fallen Shaft.",
        "Material_0": [R(20, 45, 0.06, 200, 0.85, 0.80, sadd=0.03, smax=0.32, vmin=0.6, tag="cream coat -> wet-stone"),
                       R(55, 100, 0.20, 170, 0.75, 1.05, tag="green hood -> sea-glass teal"),
                       R(350, 22, 0.40, 75, 0.55, 0.80, vmin=0.22, hg=(0.40, 0.785), nobone=r"^(hand\.|x_)", tag="red scarf -> reed green"),
                       R(195, 212, 0.30, 178, 0.85, 1.0, vmin=0.48, tag="light-blue stripes -> sea-glass")],
        "prop_pole": [R(20, 45, 0.30, 160, 0.30, 0.90, vmax=0.78, tag="brass -> verdigris bronze"),
                      R(20, 50, 0.08, 160, 0.9, 1.0, smax=0.32, vmin=0.78, hg=(0.70, 1.3), tag="lamp glass glow -> sea-glass")]},
    "ilsheta_first_bell": {"fighter": "ilsheta",
        "desc": "The honor of the year's first bell: an ochre hood and scarf on a tan coat, ten pale hour-marks at the dark hem, and a small glass bell inside the lamp.",
        "Material_0": [R(55, 100, 0.20, 36, 1.5, 1.55, tag="green hood -> ochre"),
                       R(350, 22, 0.40, 33, 1.05, 1.05, vmin=0.22, hg=(0.40, 0.785), nobone=r"^(hand\.|x_)", tag="red scarf -> ochre"),
                       R(20, 45, 0.06, 25, 1.6, 0.36, sadd=0.04, smax=0.32, vmin=0.6, hg=(0.0, 0.27), tag="coat hem -> dark umber"),
                       R(20, 45, 0.06, 32, 1.9, 0.86, sadd=0.04, smax=0.32, vmin=0.6, tag="cream coat -> tan"),
                       R(195, 212, 0.30, 30, 0.12, 1.35, vmin=0.48, nobone=r"^(hips|spine|x_spinemid|chest|neck|head)$", tag="light-blue stripes -> pale hour-marks"),
                       R(195, 235, 0.15, 28, 0.55, 0.62, nobone=r"^(head)$", hg=(0.45, 0.75), tag="blue tunic -> umber"),
                       R(205, 235, 0.12, 25, 0.45, 0.55, vmax=0.48, tag="blue tunic/legs -> dark umber hem")],
        "prop_pole": []},
    # ---------------- MARUND (base: sandstone dome h 31 s .55 (head band), rust-red quilted jacket h 18 s .86, tan apron h 31,
    #                          teal sash h 191 s .85, navy trousers h 211, brown boots, green windows, copper trim) ----------------
    "marund_gorgewalk": {"fighter": "marund",
        "desc": "A slate cowl bound with iron bands and rigid gorge-rope, as worn by the keepers of the Needlespan gorge. A coil of rope sits on his left shoulder.",
        "Material_0": [R(5, 26, 0.55, 215, 0.25, 0.70, bone=r"^head$", hg=(0.745, 1.1), tag="copper trim -> iron"),
                       R(22, 42, 0.16, 212, 0.22, 0.92, any=[{"bone": r"^head$"}, {"hg": (0.62, 0.80), "nobone": r"^(upper_arm|forearm|hand|x_)"}], tag="sandstone dome -> slate"),
                       R(120, 165, 0.30, 205, 0.55, 1.0, bone=r"^head$", tag="green windows -> pale slate-blue"),
                       R(8, 24, 0.70, 210, 0.30, 0.95, hg=(0.30, 0.80), nobone=r"^(foot|toe|shin|head|neck)", tag="red jacket -> slate blue"),
                       R(24, 40, 0.35, 34, 0.75, 1.05, hg=(0.25, 0.62), vmin=0.40, nobone=r"^(head|neck)$", tag="apron -> gorge-rope hemp"),
                       R(180, 200, 0.50, 205, 0.35, 1.20, tag="teal sash -> iron gray")],
        "prop_maul": [R(15, 30, 0.40, 210, 0.18, 0.80, vmin=0.30, hg=(0.82, 1.1), tag="copper bands -> iron")]},
    "marund_long_evening": {"fighter": "marund",
        "desc": "Plum lacquer and smoked-amber windows from the Serenade dusk festival, with a small lamp finial set on the cowl's flat top.",
        "Material_0": [R(5, 26, 0.55, None, 1.0, 1.0, bone=r"^head$", hg=(0.745, 1.1), tag="copper trim kept (finial + rims)"),
                       R(22, 42, 0.16, 318, 0.75, 0.80, any=[{"bone": r"^head$"}, {"hg": (0.62, 0.80), "nobone": r"^(upper_arm|forearm|hand|x_)"}], tag="sandstone dome -> plum lacquer"),
                       R(120, 165, 0.30, 36, 1.0, 1.0, bone=r"^head$", tag="green windows -> smoked amber"),
                       R(8, 24, 0.70, 335, 0.70, 0.95, hg=(0.30, 0.80), nobone=r"^(foot|toe|shin|head|neck)", tag="red jacket -> dusk rose-plum"),
                       R(24, 40, 0.35, 30, 0.95, 1.0, hg=(0.25, 0.62), vmin=0.40, nobone=r"^(head|neck)$", tag="apron -> amber leather (kept warm)"),
                       R(180, 200, 0.50, 40, 0.80, 1.80, tag="teal sash -> amber"),
                       R(200, 225, 0.20, 300, 0.80, 0.95, tag="navy trousers -> deep plum")],
        "prop_maul": [R(25, 45, 0.05, 318, 0.35, 0.80, smax=0.22, hg=(0.82, 1.1), tag="stone head -> plum-stone")]},
}
SRC = {"sukri": "Material_0 prop_staff", "ilsheta": "Material_0 prop_pole", "marund": "Material_0 prop_maul"}
DBG = [(255, 255, 0), (0, 255, 255), (255, 128, 0), (0, 255, 0), (255, 0, 0), (0, 0, 255), (255, 255, 255), (128, 0, 255)]


def gates(r, A, bone, names):
    g = np.ones(A.shape[:2])
    if r.get("hg"):
        lo, hi = r["hg"]; h = np.nan_to_num(A[..., 0], nan=-9)
        g *= np.clip((h - lo) / 0.02 + 0.5, 0, 1) * np.clip((hi - h) / 0.02 + 0.5, 0, 1)
    for key, want in (("bone", True), ("nobone", False)):
        if r.get(key):
            ok = np.array([bool(re.search(r[key], n)) for n in names] + [False])
            hit = ok[np.where(bone >= 0, bone, len(names))]
            g *= hit if want else ~hit
    if r.get("xabs") is not None:
        x = np.nan_to_num(np.abs(A[..., 1]), nan=9); g *= np.clip((r["xabs"] - x) / 0.01 + 0.5, 0, 1)
    if r.get("zmin") is not None:
        z = np.nan_to_num(A[..., 2], nan=-9); g *= np.clip((z - r["zmin"]) / 0.01 + 0.5, 0, 1)
    if r.get("zmax") is not None:
        z = np.nan_to_num(A[..., 2], nan=9); g *= np.clip((r["zmax"] - z) / 0.01 + 0.5, 0, 1)
    if r.get("any"):
        alt = np.zeros(A.shape[:2])
        for sub in r["any"]:
            alt = np.maximum(alt, gates(sub, A, bone, names))
        g *= alt
    return g


def protect_mask(fid, hsv, A, bone, names):
    h, s, v = hsv; m = np.zeros(h.shape)
    for pr in PROTECT.get(fid, []):
        (h0, h1, s0, s1, v0, v1, bre, hg), extra = pr[:8], (pr[8] if len(pr) > 8 else {})
        w = band(h, h0, h1, 3) * np.clip((s - s0) / 0.04 + 1, 0, 1) * np.clip((s1 - s) / 0.04 + 1, 0, 1) * \
            np.clip((v - v0) / 0.04 + 1, 0, 1) * np.clip((v1 - v) / 0.04 + 1, 0, 1)
        w *= gates(dict({"bone": bre, "hg": hg}, **extra), A, bone, names)
        m = np.maximum(m, w)
    return m


def apply(img, rules, fid, A, bone, names, debug=False, use_protect=True):
    a = np.asarray(img.convert("RGB"), dtype=np.float64) / 255.0
    h, s, v = rgb2hsv(a)
    prot = protect_mask(fid, (h, s, v), A, bone, names) if use_protect else np.zeros(h.shape)
    # 2026-12-20: blend each rule in RGB (partial weights at soft band edges no longer sweep the hue through unrelated
    # colours, e.g. rust -> slate passing through purple)
    cur = a.copy()
    taken = prot.copy(); dbg = a.copy() * 0.35
    for i, r in enumerate(rules):
        w = band(h, r["h0"], r["h1"], r["soft"]) * np.clip((s - r["smin"]) / 0.05 + 1, 0, 1) * np.clip((r["smax"] - s) / 0.05 + 1, 0, 1) * \
            np.clip((v - r["vmin"]) / 0.05 + 1, 0, 1) * np.clip((r["vmax"] - v) / 0.05 + 1, 0, 1)
        w = w * gates(r, A, bone, names) * (1 - taken)
        nh = h if r["to_h"] is None else np.full_like(h, float(r["to_h"]))
        ns = np.clip(s * r["ks"] + r["sadd"], 0, 1); nv = np.clip(v * r["kv"] + r["vadd"], 0, 1)
        tgt = hsv2rgb(nh % 360, ns, nv)
        cur = cur * (1 - w[..., None]) + tgt * w[..., None]
        taken = np.clip(taken + w, 0, 1)
        dbg = dbg * (1 - w[..., None]) + w[..., None] * (np.array(DBG[i % len(DBG)]) / 255.0)
    dbg = dbg * (1 - prot[..., None]) + prot[..., None] * np.array([1.0, 0.0, 1.0])
    if debug:
        return Image.fromarray((np.clip(dbg, 0, 1) * 255 + 0.5).astype(np.uint8)), float(prot.mean())
    out = cur
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)), float((taken - prot).clip(0).mean())


if __name__ == "__main__":
    debug = "--debug" in sys.argv
    want = [x for x in sys.argv[1:] if not x.startswith("--")] or list(SKINS)
    rep = {}
    for sid in want:
        cfg = SKINS[sid]; fid = cfg["fighter"]; od = OUT / (sid + ("_debug" if debug else "")); od.mkdir(parents=True, exist_ok=True)
        tiles = []
        for mat in SRC[fid].split():
            rules = cfg.get(mat, [])
            if not rules and not debug:
                continue
            src = Image.open(TEX / fid / "base" / f"{mat}.webp")
            z = np.load(TEX / fid / f"{mat}_attr.npz"); A, bone, names = z["A"], z["bone"], list(z["bones"])
            out, cov = apply(src, rules, fid, A, bone, names, debug=debug, use_protect=(mat == "Material_0"))
            base_sz = (TEX / fid / "base" / f"{mat}.webp").stat().st_size; budget = base_sz * 1.03
            for q in (90, 86, 82, 78, 74, 70, 66, 62, 58, 54, 50):
                out.save(od / f"{mat}.webp", "WEBP", quality=q, method=6)
                if (od / f"{mat}.webp").stat().st_size <= budget or debug:
                    break
            rep[f"{sid}/{mat}"] = {"moved_share": round(cov, 3), "bytes": (od / f"{mat}.webp").stat().st_size, "quality": q, "base_bytes": base_sz}
            tiles += [src.convert("RGB").resize((512, 512)), out.resize((512, 512))]
        if tiles and not debug:
            W = Image.new("RGB", (512 * len(tiles), 512))
            for i, t in enumerate(tiles): W.paste(t, (i * 512, 0))
            W.save(OUT / f"_preview_{sid}.png")
    print(json.dumps(rep, indent=1))
