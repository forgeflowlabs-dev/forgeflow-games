"""contact sheet: python -I sheet.py <out.jpg> <img> [img ...]  (RGBA flattened on grey, same height)"""
import sys
from PIL import Image
out, fs = sys.argv[1], sys.argv[2:]
H = 640; ts = []
for f in fs:
    i = Image.open(f).convert("RGBA"); import os; b = Image.new("RGB", i.size, tuple(int(x) for x in os.environ.get("BG", "200,200,205").split(","))); b.paste(i, mask=i.split()[3])
    ts.append(b.resize((int(i.width * H / i.height), H)))
s = Image.new("RGB", (sum(t.width for t in ts) + 6 * len(ts), H), (40, 40, 40)); x = 0
for t in ts:
    s.paste(t, (x, 0)); x += t.width + 6
s.save(out, quality=88); print(out, s.size)
