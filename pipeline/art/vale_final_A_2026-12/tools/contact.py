"""Owner contact sheet (vale_final_A 2026-12-19): per fighter, OLD live art on top, NEW art below (splash + portrait per
look, icon at the end), plus a strip of the look's GLB render (front) under NEW so the art can be judged against the model.
usage: python -I contact.py [fid ...] -> contact_<fid>_old_vs_new.png per fighter + contact_sheet_old_vs_new.png (all)"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
HERE = Path(__file__).resolve().parent.parent
O = HERE / "live" / "old"
man = json.loads((HERE / "art_manifest.json").read_text(encoding="utf-8"))
SW, SH, P, GAP, R = 480, 270, 270, 10, 210
LW = SW + P + R + GAP
W = 90 + 3 * LW + 140
try: F = ImageFont.truetype("arial.ttf", 18)
except OSError: F = ImageFont.load_default()
def ph(w, h): return Image.new("RGB", (w, h), (60, 20, 20))
def op(p, size): return Image.open(p).convert("RGB").resize(size) if p and Path(p).exists() else ph(*size)
allrows = []
for fid in sys.argv[1:] or ("burdam", "ervet", "hesmi"):
    rows = []; looks = list(man[fid]["looks"])
    for lab in ("OLD", "NEW"):
        r = Image.new("RGB", (W, SH + 30), (24, 26, 30)); d = ImageDraw.Draw(r)
        d.text((8, 30 + SH // 2 - 10), lab, fill=(255, 220, 120) if lab == "NEW" else (200, 200, 200), font=F)
        for i, look in enumerate(looks):
            x = 90 + i * LW; e = man[fid]["looks"][look]
            sp = O / f"{look}_splash.webp" if lab == "OLD" else e.get("splash")
            po = O / f"{look}_portrait.webp" if lab == "OLD" else e.get("portrait")
            r.paste(op(sp, (SW, SH)), (x, 28)); r.paste(op(po, (P, P)), (x + SW, 28))
            if lab == "NEW":   # the look's model render (front three-quarter), the identity the art must match
                g = HERE / "shots" / f"ref_{look}_full.png"
                if g.exists():
                    im = Image.open(g).convert("RGB"); im = im.crop((90, 60, 610, 900)).resize((R - 10, SH))
                    r.paste(im, (x + SW + P + 5, 28))
                d.text((x + SW + P + 5, 4), "model", fill=(160, 200, 160), font=F)
            d.text((x, 4), f"{look}  ({lab.lower()})", fill=(230, 230, 230), font=F)
        ic = O / f"{fid}_icon.png" if lab == "OLD" else man[fid]["icon"]
        r.paste(op(ic, (128, 128)), (90 + 3 * LW, 28)); d.text((90 + 3 * LW, 4), "icon", fill=(230, 230, 230), font=F)
        rows.append(r)
    sheet = Image.new("RGB", (W, sum(x.height for x in rows)), (24, 26, 30)); y = 0
    for x in rows: sheet.paste(x, (0, y)); y += x.height
    out = HERE / f"contact_{fid}_old_vs_new.png"; sheet.save(out); print(out, sheet.size)
    allrows += rows + [Image.new("RGB", (W, 16), (60, 60, 60))]
sheet = Image.new("RGB", (W, sum(x.height for x in allrows)), (24, 26, 30)); y = 0
for x in allrows: sheet.paste(x, (0, y)); y += x.height
sheet.save(HERE / "contact_sheet_old_vs_new.png"); print(HERE / "contact_sheet_old_vs_new.png", sheet.size)
