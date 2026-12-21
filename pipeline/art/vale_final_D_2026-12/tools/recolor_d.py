"""Alt-skin recolours of the NEW vashil / tunlan / rishal base models (2026-12-20). Adapted from the pilot's
tools/skin_recolor.py (same HSV band rules, same soft edges, same byte budget) plus REGION filters: every texel knows the
bone group and bind-pose height (normalised -1..1) of the triangle that covers it (tools/uvlabel.py), so parts that share
a colour (Tunlan's hat / vest / boots are one brown; her robe is skin-toned) can be recoloured apart. Skin is protected by
the region (hands) and by saturation caps. Targets come from each skin's catalog description (live/catalog_2026.12.2.json).
usage: python -I recolor_d.py [skin_id ...] -> build/_tex/<fid>/<skin>/<material>.webp + shots/_tex_<skin>.jpg"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
sys.path.insert(0, str(Path(__file__).resolve().parent))
from skin_recolor import rgb2hsv, hsv2rgb, band
from uvlabel import load

P = Path(__file__).resolve().parent.parent
TEX = P / "build" / "_tex"


def R(h0, h1, smin, to_h, ks, kv, sadd=0.0, vadd=0.0, vmin=0.0, vmax=1.0, smax=1.0, soft=14.0, g=None, y0=-9, y1=9, neutral=False):
    """hue band [h0,h1] (or neutral=True: any hue, sat <= smax) with sat/val window, optional region: bone groups g, height y0..y1"""
    return dict(h0=h0, h1=h1, smin=smin, smax=smax, vmin=vmin, vmax=vmax, to_h=to_h, ks=ks, sadd=sadd, kv=kv, vadd=vadd, soft=soft,
                g=g, y0=y0, y1=y1, neutral=neutral)


ALL = None
BODY = ("arm", "torso", "leg", "foot")           # not head, not hands
SKINS = {
    # VASHIL: navy quilted coat (h200-220 s.43 v.31), cream scarf (neutral v.88), brown leather gloves/boots (h20 s.41 v.31),
    # purple rope belt (h260 s.70 v.31), purple glass bells + visor (head y>.75, h260 s.32 v.73), white helmet, gold trim.
    "vashil_chalkline": {"fighter": "vashil", "desc": "ink-gray robe with chalk line-work; the bells stay clear glass",
        "Material_0": [R(180, 240, 0.18, 214, 0.14, 0.95),                                   # navy coat -> ink gray
                       R(34, 62, 0.18, 42, 0.10, 1.55, vadd=0.10, vmin=0.36),                # gold trim -> chalk lines
                       R(240, 305, 0.18, 200, 0.22, 1.25, vadd=0.10, g=("head",), y0=0.7),   # purple bells / visor -> clear glass
                       R(240, 305, 0.18, 40, 0.10, 2.4, vadd=0.04, g=BODY),                  # purple rope belt -> chalk rope
                       R(8, 34, 0.20, 24, 0.45, 0.85, vmax=0.5)],                            # leather -> ink-dark leather
        "prop_rod": [R(12, 55, 0.18, 214, 0.15, 0.62)]},                                     # gilt spiral -> ink spiral on chalk
    "vashil_first_bell": {"fighter": "vashil", "desc": "pale dial-stone robe and a dark hem; ten bells (bells: warm dial gold)",
        "Material_0": [R(180, 240, 0.18, 214, 0.30, 0.62, g=("leg",), y1=-0.245),             # coat skirt below the knee -> dark hem
                       R(180, 240, 0.18, 38, 0.34, 2.35, vadd=0.04),                         # navy coat -> pale dial-stone
                       R(240, 305, 0.18, 44, 0.85, 1.10, vadd=0.04, g=("head",), y0=0.7)],   # purple bells -> dial gold
        "prop_rod": []},
    # TUNLAN: hat top dark brown (head y>.75 h0 s.61 v.20), hat underside lamp-orange (head y>.75 h20 s.53 v.84), tan robe
    # (h20 s.44 v.62), dark brown vest / boots (h0-20 v.19), purple sash (h300 s.64 v.15), skin hands (h20 s.33 v.80), mask.
    "tunlan_noon_fair": {"fighter": "tunlan", "desc": "painted paper lampshade hat in rose-lilac and chalk (Shadowless Noon fair)",
        "Material_0": [R(330, 40, 0.20, 318, 0.62, 3.1, g=("head",), y0=0.75, vmax=0.42),    # hat top -> rose-lilac paper
                       R(5, 50, 0.20, 40, 0.18, 1.12, vadd=0.04, g=("head",), y0=0.75, vmin=0.5),   # hat underside -> chalk paper
                       R(5, 50, 0.20, 36, 0.40, 1.38, vadd=0.04, g=BODY, vmin=0.40),         # tan robe -> chalk
                       R(330, 40, 0.20, 316, 0.60, 2.4, g=("torso", "arm", "leg"), vmax=0.32, y0=-0.55),  # vest -> deep rose-lilac
                       R(275, 330, 0.25, 292, 0.55, 2.8, g=BODY)],                           # violet sash -> lilac
        "prop_lamp": []},
    "tunlan_lamplit": {"fighter": "tunlan", "desc": "walnut shade-hat with lampresin panels; shadows in muted violet",
        "Material_0": [R(330, 40, 0.20, 20, 1.0, 1.65, g=("head",), y0=0.75, vmax=0.42),     # hat top -> walnut
                       R(5, 50, 0.20, 36, 1.3, 1.05, g=("head",), y0=0.75, vmin=0.5),        # underside -> lampresin amber
                       R(5, 50, 0.20, 268, 0.52, 0.78, g=BODY, vmin=0.40),                   # tan robe -> muted violet (#6A5C7A family)
                       R(275, 330, 0.25, 34, 1.15, 3.0, g=BODY)],                            # violet sash -> lampresin amber
        "prop_lamp": []},
    # RISHAL: crimson vest / wraps (h340-0 s.89 v.38), cream sash / wraps / boots (h20 s<.30 v>.8), skin (h20 s.38 v.7-.8),
    # gold trim (h40), steel pauldrons (arm y>.5 neutral v.46), gray trousers (neutral v.35), gray hair (head, neutral),
    # rose crystal visor + shin plates (h340 s.40 v.82). Knives: rose glass blade, gold guard, crimson grip.
    "rishal_chalkline": {"fighter": "rishal", "desc": "ink-gray steel drawn over with chalk line-work",
        "Material_0": [R(325, 15, 0.55, 214, 0.12, 0.92, vmax=0.6),                          # crimson -> ink gray
                       R(325, 358, 0.22, 205, 0.30, 1.12, vmin=0.6, soft=6),                          # rose crystals / visor -> chalk glass
                       R(30, 58, 0.15, 42, 0.10, 1.35, vadd=0.10, vmin=0.4, g=("torso", "leg", "foot")),  # gold trim -> chalk line-work (not on skin regions)
                       R(0, 360, 0.0, 214, 1.0, 0.72, sadd=0.04, smax=0.14, vmin=0.2, vmax=0.7, g=("arm",), y0=0.5, neutral=True)],  # steel pauldrons -> ink steel
        "prop_knife_r": [R(318, 20, 0.15, 205, 0.32, 1.10, vmin=0.55),                       # rose glass -> chalk glass
                         R(325, 15, 0.50, 214, 0.12, 0.90, vmax=0.55),                       # crimson grip -> ink
                         R(15, 58, 0.18, 210, 0.12, 1.12)]},                                 # gilt guard -> pale steel
    "rishal_lamplit": {"fighter": "rishal", "desc": "smoked lampresin visor and walnut armor",
        "Material_0": [R(325, 15, 0.55, 22, 0.72, 1.05, vmax=0.6),                           # crimson -> walnut
                       R(325, 358, 0.22, 34, 1.7, 0.80, vmin=0.6, soft=6),                            # rose visor / crystals -> smoked lampresin
                       R(0, 360, 0.0, 24, 1.0, 0.85, sadd=0.42, smax=0.14, vmin=0.2, vmax=0.7, g=("arm",), y0=0.5, neutral=True),  # pauldrons -> walnut
                       R(0, 360, 0.0, 26, 1.0, 0.78, sadd=0.10, smax=0.14, vmin=0.15, vmax=0.6, g=("leg",), y1=0.0, neutral=True)],  # trousers -> warm charcoal
        "prop_knife_r": [R(318, 20, 0.15, 34, 1.6, 0.85, vmin=0.55),                         # rose glass -> lampresin amber
                         R(325, 15, 0.50, 22, 0.72, 1.0, vmax=0.55)]},                       # crimson grip -> walnut
}


def apply(img, rules, lab):
    a = np.asarray(img.convert("RGB"), dtype=np.float64) / 255.0
    h, s, v = rgb2hsv(a)
    tri, cov, ty, tg, ypix = lab
    Y = ypix; Gp = tg[tri]
    oh, os_, ov = h.copy(), s.copy(), v.copy()
    taken = np.zeros_like(h)
    for r in rules:
        hw = np.ones_like(h) if r["neutral"] else band(h, r["h0"], r["h1"], r["soft"])
        w = hw * np.clip((s - r["smin"]) / 0.06 + 1, 0, 1) * np.clip((r["smax"] - s) / 0.05 + 1, 0, 1) * \
            np.clip((v - r["vmin"]) / 0.05 + 1, 0, 1) * np.clip((r["vmax"] - v) / 0.05 + 1, 0, 1)
        if r["g"] is not None or r["y0"] > -9 or r["y1"] < 9:
            reg = ((np.isin(Gp, r["g"]) if r["g"] is not None else True) & (Y >= r["y0"]) & (Y < r["y1"])).astype(np.float64)
            reg = np.asarray(Image.fromarray((reg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float64) / 255
            w = w * reg
        w = w * (1 - taken)
        nh = h if r["to_h"] is None else np.full_like(h, float(r["to_h"]))
        ns = np.clip(s * r["ks"] + r["sadd"], 0, 1); nv = np.clip(v * r["kv"] + r["vadd"], 0, 1)
        dh = ((nh - h + 180) % 360) - 180
        oh = oh + w * dh; os_ = os_ + w * (ns - s); ov = ov + w * (nv - v)
        taken = np.clip(taken + w, 0, 1)
    out = hsv2rgb(oh % 360, np.clip(os_, 0, 1), np.clip(ov, 0, 1))
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)), float((taken * cov).sum() / max(cov.sum(), 1))


if __name__ == "__main__":
    want = sys.argv[1:] or list(SKINS)
    rep = {}
    for sid in want:
        cfg = SKINS[sid]; fid = cfg["fighter"]; od = TEX / fid / sid; od.mkdir(parents=True, exist_ok=True)
        tiles = []
        for mat in [k for k in cfg if k not in ("fighter", "desc")]:
            for old in od.glob(f"{mat}.webp"): old.unlink()
            rules = cfg[mat]
            if not rules: continue
            src = Image.open(TEX / fid / "base" / f"{mat}.webp")
            out, cov = apply(src, rules, load(fid, mat))
            budget = (TEX / fid / "base" / f"{mat}.webp").stat().st_size * 1.03
            for q in (90, 86, 82, 78, 74, 70, 66, 62, 58, 54, 50):
                out.save(od / f"{mat}.webp", "WEBP", quality=q, method=6)
                if (od / f"{mat}.webp").stat().st_size <= budget: break
            rep[f"{sid}/{mat}"] = {"recoloured_share": round(cov, 3), "bytes": (od / f"{mat}.webp").stat().st_size, "quality": q}
            tiles += [src.resize((640, 640)), out.resize((640, 640))]
        if tiles:
            W = Image.new("RGB", (640 * len(tiles), 640))
            for i, t in enumerate(tiles): W.paste(t.convert("RGB"), (i * 640, 0))
            W.save(P / "shots" / f"_tex_{sid}.jpg", quality=85)
    print(json.dumps(rep, indent=1))
