"""Owner contact sheets: per fighter, OLD live art row over NEW art row (splash + portrait per look, icon at the end).
Writes contact_<fid>_old_vs_new.jpg per fighter and contact_sheet_old_vs_new.jpg with all four."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
H = Path(__file__).resolve().parent.parent
L = H / "live" / "img"
man = json.loads((H / "art_manifest.json").read_text(encoding="utf-8"))
SW, SH, P, GAP = 480, 270, 270, 10
LW = SW + P + GAP
W = 90 + 3 * LW + 140
try: F = ImageFont.truetype("arial.ttf", 18)
except OSError: F = ImageFont.load_default()
allrows = []
for fid in ("kemdo", "nurrow", "odrum", "ulkro"):
    looks = list(man[fid]["looks"]); rows = []
    for lab in ("OLD", "NEW"):
        r = Image.new("RGB", (W, SH + 30), (24, 26, 30)); d = ImageDraw.Draw(r)
        d.text((8, 30 + SH // 2 - 10), lab, fill=(255, 220, 120) if lab == "NEW" else (200, 200, 200), font=F)
        for i, look in enumerate(looks):
            x = 90 + i * LW
            sp = L / f"{look}_splash_live.webp" if lab == "OLD" else Path(man[fid]["looks"][look]["splash"])
            po = L / f"{look}_portrait_live.webp" if lab == "OLD" else Path(man[fid]["looks"][look]["portrait"])
            r.paste(Image.open(sp).convert("RGB").resize((SW, SH)), (x, 28)); r.paste(Image.open(po).convert("RGB").resize((P, P)), (x + SW, 28))
            d.text((x, 4), f"{look}  ({lab.lower()})", fill=(230, 230, 230), font=F)
        ic = L / f"{fid}_icon_live.png" if lab == "OLD" else Path(man[fid]["icon"])
        r.paste(Image.open(ic).convert("RGB"), (90 + 3 * LW, 28)); d.text((90 + 3 * LW, 4), "icon", fill=(230, 230, 230), font=F)
        rows.append(r)
    s = Image.new("RGB", (W, sum(r.height for r in rows)), (24, 26, 30)); y = 0
    for r in rows: s.paste(r, (0, y)); y += r.height
    s.save(H / f"contact_{fid}_old_vs_new.jpg", quality=88)
    allrows += rows + [Image.new("RGB", (W, 16), (60, 60, 60))]
sheet = Image.new("RGB", (W, sum(r.height for r in allrows)), (24, 26, 30)); y = 0
for r in allrows: sheet.paste(r, (0, y)); y += r.height
out = H / "contact_sheet_old_vs_new.jpg"; sheet.save(out, quality=88); print(out, sheet.size)
