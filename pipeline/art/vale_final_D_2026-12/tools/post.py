"""Shipped picture files in the LIVE formats (2026-12-20): portrait 512x512 WebP RGB, splash 1600x900 WebP RGB, icon
128x128 PNG RGB. Takes the chosen raw try (images/_choice.json {"<look>_<kind>": n}, default = latest try), centre-crops to
the aspect, resizes (Lanczos) and saves; WebP quality = the highest of 90..60 whose file is <= 1.4 x the old live file
(live sizes 21-156 KB). usage: python -I post.py -> images/<look>_<kind>.webp, images/<fid>_icon.png, images/_post.json"""
import json, re
from pathlib import Path
from PIL import Image
P = Path(__file__).resolve().parent.parent
RAW = P / "images" / "_raw"; OLD = P / "live" / "old"
SPEC = {"portrait": (512, 512), "splash": (1600, 900), "icon": (128, 128)}
choice = json.load(open(P / "images" / "_choice.json")) if (P / "images" / "_choice.json").exists() else {}
tries = {}
for f in RAW.glob("*.png"):
    m = re.match(r"(.+)_(portrait|splash|icon)_(\d+)\.png$", f.name)
    if m: tries.setdefault(f"{m[1]}_{m[2]}", []).append(int(m[3]))
rep = {}
for key, ns in sorted(tries.items()):
    look, kind = key.rsplit("_", 1)
    n = choice.get(key, max(ns))
    im = Image.open(RAW / f"{key}_{n}.png").convert("RGB")
    box = choice.get("_crop", {}).get(key)   # optional framing crop on the raw (e.g. a tighter icon), before the aspect crop
    if box: im = im.crop(tuple(box))
    W, H = SPEC[kind]; ar = W / H; w, h = im.size
    if w / h > ar: nw = round(h * ar); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else: nh = round(w / ar); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    im = im.resize((W, H), Image.LANCZOS)
    fid = look.split("_")[0]
    if kind == "icon":
        out = P / "images" / f"{fid}_icon.png"; im.save(out, "PNG", optimize=True); q = None
        old = OLD / f"{fid}_art_icon.png"
    else:
        out = P / "images" / f"{look}_{kind}.webp"; old = OLD / f"{look}_{kind}.webp"
        budget = old.stat().st_size * 1.4
        for q in (90, 86, 82, 78, 74, 70, 66, 62):
            im.save(out, "WEBP", quality=q, method=6)
            if out.stat().st_size <= budget: break
    chk = Image.open(out)
    rep[key] = {"try": n, "crop": box, "file": out.name, "size": chk.size, "mode": chk.mode, "format": chk.format, "bytes": out.stat().st_size,
                "old_bytes": old.stat().st_size, "quality": q}
json.dump(rep, open(P / "images" / "_post.json", "w"), indent=1)
for k, v in rep.items(): print(k, v)
