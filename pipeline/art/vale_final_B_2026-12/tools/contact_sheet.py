"""Old-vs-new contact sheet per fighter (2026-12-20). Per look: OLD live splash | portrait (| icon) then NEW the same,
plus the old live model vs the new GLB / skin in game (shots/, idle frame) when present.
usage: python -I contact_sheet.py -> contact_<fighter>.jpg in this folder"""
import json, os
from pathlib import Path
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent
LOOKS = {"sukri": ["sukri_base", "sukri_stillwater", "sukri_shadeprint"],
         "ilsheta": ["ilsheta_base", "ilsheta_stillwater", "ilsheta_first_bell"],
         "marund": ["marund_base", "marund_gorgewalk", "marund_long_evening"]}
TAG = {0: "fb0", 1: "fsk1", 2: "fsk2"}
SW, SH, PS = 480, 270, 270


def live(name):
    for d in (P / "live" / "img",):
        for p in sorted(d.glob(name + ".*")):
            return Image.open(p).convert("RGB")
    return None


def tile(im, w, h):
    t = Image.new("RGB", (w, h), (30, 30, 30))
    if im is not None:
        im = im.copy(); im.thumbnail((w, h)); t.paste(im, ((w - im.width) // 2, (h - im.height) // 2))
    return t


def shot(fid, tag):
    p = P / "shots" / f"cmp_{fid}_{tag}_idle_0.png"
    if not p.exists():
        return None
    im = Image.open(p).convert("RGB"); W, H = im.size
    return im.crop((W // 2 - 300, H // 2 - 260, W // 2 + 300, H // 2 + 140))


for fid, looks in LOOKS.items():
    rows = []
    for i, lk in enumerate(looks):
        old = [live(f"{lk}_splash"), live(f"{lk}_portrait")] + ([live(f"{fid}_art_icon")] if i == 0 else [None])
        new = [Path(P / f"{lk}_splash.webp"), Path(P / f"{lk}_portrait.webp")] + ([P / f"{fid}_icon.png"] if i == 0 else [None])
        new = [Image.open(x).convert("RGB") if x and x.exists() else None for x in new]
        r = Image.new("RGB", (2 * (SW + PS + 140) + 2 * 360 + 40, SH + 30), (12, 12, 12)); d = ImageDraw.Draw(r)
        x = 0
        for lab, ims, gs in (("OLD", old, shot(fid, "old")), ("NEW", new, shot(fid, TAG[i]))):
            d.text((x + 4, 2), f"{lab} {lk}", fill=(255, 230, 120))
            r.paste(tile(ims[0], SW, SH), (x, 30)); r.paste(tile(ims[1], PS, PS), (x + SW, 30))
            r.paste(tile(ims[2], 128, 128), (x + SW + PS + 6, 30))
            r.paste(tile(gs, 360, SH), (x + SW + PS + 140, 30)); x += SW + PS + 140 + 360 + 20
        rows.append(r)
    sheet = Image.new("RGB", (rows[0].width, sum(r.height for r in rows)))
    y = 0
    for r in rows:
        sheet.paste(r, (0, y)); y += r.height
    sheet.save(P / f"contact_{fid}.jpg", quality=88); print("contact", fid, sheet.size)
