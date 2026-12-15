"""python duel_sheet.py <label> [--from=N] [--to=N] [--step=1] [--cols=6] [--w=320] [--out=name.jpg] [--title=text]
Duel-onscreen lane: a strip / contact sheet of duel_strip.mjs frames, each tagged with
its sim time and the sim events of that frame (shots/<label>/rows.json)."""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
label = args[0]
d = os.path.join(HERE, "shots", label)
meta = json.load(open(os.path.join(d, "rows.json")))
idx = meta["index"]
a, b, step = int(opt.get("from", 0)), int(opt.get("to", len(idx) - 1)), int(opt.get("step", 1))
cols, W = int(opt.get("cols", 6)), int(opt.get("w", 320))
sel = idx[a:b + 1:step]
try:
    font = ImageFont.truetype("arial.ttf", 13); big = ImageFont.truetype("arialbd.ttf", 18)
except Exception:
    font = ImageFont.load_default(); big = font
ims = []
for it in sel:
    im = Image.open(os.path.join(d, it["frame"])).convert("RGB")
    im = im.resize((W, int(im.height * W / im.width)))
    ims.append((im, it))
H = ims[0][0].height + 30
title = opt.get("title")
top = 30 if title else 0
rows = (len(ims) + cols - 1) // cols
sheet = Image.new("RGB", (W * cols, H * rows + top), (16, 12, 8))
dr = ImageDraw.Draw(sheet)
if title:
    dr.text((8, 5), title, fill=(255, 225, 150), font=big)
for n, (im, it) in enumerate(ims):
    x, y = (n % cols) * W, (n // cols) * H + top
    sheet.paste(im, (x, y))
    ev = " ".join(e for e in it["ev"] if not e.startswith("ridden"))[:46]
    dr.text((x + 4, y + im.height + 2), f'#{it["frame"][2:7]} t={it["t"]:.2f}', fill=(230, 220, 200), font=font)
    if ev:
        dr.text((x + 4, y + im.height + 15), ev, fill=(255, 190, 90), font=font)
out = os.path.join(d, opt.get("out", f"_sheet_{a}_{b}.jpg"))
sheet.save(out, quality=85)
print(out)
