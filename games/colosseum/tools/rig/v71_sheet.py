# v71 view lane: contact sheet. python v71_sheet.py <dir> <out.jpg> [cols] [width] [first] [last] [step]
import sys, os, json
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
W = int(sys.argv[4]) if len(sys.argv) > 4 else 480
fs = sorted(f for f in os.listdir(d) if f.startswith("f_") and f.endswith(".jpg"))
a = int(sys.argv[5]) if len(sys.argv) > 5 else 0
b = int(sys.argv[6]) if len(sys.argv) > 6 else 10**9
st = int(sys.argv[7]) if len(sys.argv) > 7 else 1
meta = {}
mp = os.path.join(d, "f_meta.json")
if os.path.exists(mp):
    for m in json.load(open(mp)): meta[m.get("i", m.get("k"))] = m.get("t")
sel = [f for f in fs if a <= int(f[2:-4]) <= b][::st]
ims = [Image.open(os.path.join(d, f)) for f in sel]
H = int(ims[0].height * W / ims[0].width)
rows = (len(ims) + cols - 1) // cols
S = Image.new("RGB", (cols * W, rows * H), "black")
for i, (f, im) in enumerate(zip(sel, ims)):
    im = im.resize((W, H)); x, y = (i % cols) * W, (i // cols) * H
    S.paste(im, (x, y)); dr = ImageDraw.Draw(S)
    k = int(f[2:-4]); lab = f"{k}" + (f"  {meta[k]/1000:.2f}s" if k in meta and meta[k] is not None else "")
    dr.rectangle([x, y, x + 120, y + 16], fill="black"); dr.text((x + 3, y + 2), lab, fill="yellow")
S.save(out, quality=82)
print(out, len(ims))
