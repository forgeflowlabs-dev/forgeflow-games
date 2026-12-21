"""Owner contact sheet: per fighter, OLD live art on top, NEW art below (splash + portrait per look, icon at the end)."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
HERE = Path(__file__).resolve().parent.parent
O = HERE / "_work" / "old"
man = json.loads((HERE / "art_manifest.json").read_text(encoding="utf-8"))
SW, SH, P, GAP = 480, 270, 270, 10
LW = SW + P + GAP
W = 90 + 3 * LW + 140
try: F = ImageFont.truetype("arial.ttf", 18)
except OSError: F = ImageFont.load_default()
rows = []
for fid in ("dunsom", "ardit", "lisvel"):
    looks = list(man[fid]["looks"])
    for lab in ("OLD", "NEW"):
        r = Image.new("RGB", (W, SH + 30), (24, 26, 30)); d = ImageDraw.Draw(r)
        d.text((8, 30 + SH // 2 - 10), lab, fill=(255, 220, 120) if lab == "NEW" else (200, 200, 200), font=F)
        for i, look in enumerate(looks):
            x = 90 + i * LW
            sp = O / f"{look}_splash.webp" if lab == "OLD" else Path(man[fid]["looks"][look]["splash"])
            po = O / f"{look}_portrait.webp" if lab == "OLD" else Path(man[fid]["looks"][look]["portrait"])
            r.paste(Image.open(sp).convert("RGB").resize((SW, SH)), (x, 28)); r.paste(Image.open(po).convert("RGB").resize((P, P)), (x + SW, 28))
            d.text((x, 4), f"{look}  ({lab.lower()})", fill=(230, 230, 230), font=F)
        ic = O / f"{fid}_fart_icon.png" if lab == "OLD" else Path(man[fid]["icon"])
        r.paste(Image.open(ic).convert("RGB"), (90 + 3 * LW, 28)); d.text((90 + 3 * LW, 4), "icon", fill=(230, 230, 230), font=F)
        rows.append(r)
    rows.append(Image.new("RGB", (W, 16), (60, 60, 60)))
sheet = Image.new("RGB", (W, sum(r.height for r in rows)), (24, 26, 30)); y = 0
for r in rows: sheet.paste(r, (0, y)); y += r.height
out = HERE / "contact_sheet_old_vs_new.png"; sheet.save(out); print(out, sheet.size)
