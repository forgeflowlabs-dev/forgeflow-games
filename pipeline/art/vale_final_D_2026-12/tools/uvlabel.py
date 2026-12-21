"""UV-space triangle labels for region-aware recolours (2026-12-20). For each base-colour texture, every texel gets the
index of the triangle that covers it (padding: nearest label, dilated), so a texel's bone group and bind-pose height are
known. usage: python -I uvlabel.py <fid> [stats] -> build/_tex/<fid>/label_<material>.npz"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
P = Path(__file__).resolve().parent.parent
GROUP = lambda b: ("head" if b in ("head", "neck") else "hand" if (b.startswith("hand") or b.startswith("x_") and b[2:4] in ("th", "in", "mi", "ri", "pi")) else
                   "arm" if b.split(".")[0] in ("shoulder", "upper_arm", "forearm") else "leg" if b.split(".")[0] in ("thigh", "shin") else
                   "foot" if b.split(".")[0] in ("foot", "toe") else "torso")


def build(fid, size=2048):
    geo = json.load(open(P / "build" / "_tex" / fid / "geo.json"))
    out = {}
    for mat in sorted({g["material"] for g in geo if g["material"] != "accent"}):
        im = Image.new("I", (size, size), 0); d = ImageDraw.Draw(im)
        ty, tg, tid = [0.0], ["none"], 0
        ypix = np.full((size, size), np.nan)
        for g in geo:
            if g["material"] != mat: continue
            uv = np.array(g["uv"]).reshape(-1, 2) * size; pos = np.array(g["pos"]).reshape(-1, 3); idx = np.array(g["idx"]).reshape(-1, 3)
            for t in idx:
                tid += 1
                d.polygon([tuple(uv[k]) for k in t], fill=tid)
                # per-texel bind height (barycentric), so height cuts are straight lines, not triangle saw-teeth
                q = uv[t]; x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int) + 1
                x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, size), min(y1, size)
                if x1 > x0 and y1 > y0:
                    X, Yg = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
                    (ax, ay), (bx, by), (cx, cy) = q; den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
                    if abs(den) > 1e-9:
                        l1 = ((by - cy) * (X - cx) + (cx - bx) * (Yg - cy)) / den; l2 = ((cy - ay) * (X - cx) + (ax - cx) * (Yg - cy)) / den; l3 = 1 - l1 - l2
                        ins = (l1 > -0.02) & (l2 > -0.02) & (l3 > -0.02)
                        yv = l1 * pos[t[0], 1] + l2 * pos[t[1], 1] + l3 * pos[t[2], 1]
                        sub = ypix[y0:y1, x0:x1]; sub[ins] = yv[ins]
                ty.append(float(pos[t, 1].mean()))
                bs = [GROUP(g["bone"][k]) for k in t]; tg.append(max(set(bs), key=bs.count))
        a = np.asarray(im).astype(np.int32)
        cov = a > 0
        # dilate labels into the UV padding (8 px) so bleed texels follow their island
        cur = Image.fromarray(a.astype(np.int32), "I")
        for _ in range(4):
            mx = np.asarray(cur.filter(ImageFilter.MaxFilter(5))).astype(np.int32)
            a2 = np.asarray(cur).astype(np.int32); a2 = np.where(a2 > 0, a2, mx); cur = Image.fromarray(a2, "I")
        a = np.asarray(cur).astype(np.int32)
        ty = np.array(ty); ypix = np.where(np.isnan(ypix), ty[a], ypix)   # padding: its island's triangle height
        np.savez_compressed(P / "build" / "_tex" / fid / f"label_{mat}.npz", tri=a, cov=cov, ty=ty, tg=np.array(tg), ypix=ypix.astype(np.float32))
        out[mat] = (a, cov, np.array(ty), np.array(tg))
    return out


def load(fid, mat):
    z = np.load(P / "build" / "_tex" / fid / f"label_{mat}.npz")
    return z["tri"], z["cov"], z["ty"], z["tg"], z["ypix"]


if __name__ == "__main__":
    fid = sys.argv[1]
    res = build(fid)
    if "stats" in sys.argv:
        sys.path.insert(0, str(P / "tools"))
        from skin_recolor import rgb2hsv
        for mat, (a, cov, ty, tg) in res.items():
            img = np.asarray(Image.open(P / "build" / "_tex" / fid / "base" / f"{mat}.webp").convert("RGB"), dtype=np.float64)[::4, ::4] / 255
            h, s, v = rgb2hsv(img); A = a[::4, ::4]; C = cov[::4, ::4]
            Y = ty[A]; Gp = tg[A]
            print(f"== {fid} {mat} coverage {C.mean():.2f}")
            for grp in sorted(set(Gp[C])):
                for y0, y1 in ((-1.1, -0.5), (-0.5, 0.0), (0.0, 0.5), (0.5, 0.75), (0.75, 1.1)):
                    m = C & (Gp == grp) & (Y >= y0) & (Y < y1)
                    if m.sum() < 30: continue
                    # cluster by coarse colour: hue bin (30 deg) for sat>0.15, else neutral by value
                    keys = np.where(s[m] > 0.15, (h[m] // 20).astype(int) * 20, -1 - (v[m] * 4).astype(int))
                    u, c = np.unique(keys, return_counts=True); o = np.argsort(-c)[:5]
                    desc = []
                    for k, n in zip(u[o], c[o]):
                        mm = keys == k
                        desc.append(f"{'h%d' % k if k >= 0 else 'neutral'} {n / m.sum():.0%} s{np.median(s[m][mm]):.2f} v{np.median(v[m][mm]):.2f}")
                    print(f"  {grp:5s} y[{y0:+.2f},{y1:+.2f}) n={m.sum():5d}: " + " | ".join(desc))
