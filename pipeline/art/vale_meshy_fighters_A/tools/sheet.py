"""contact sheet: python tools/sheet.py out.jpg a.png b.png ... (scaled to a common height)"""
import sys
from PIL import Image
out, ims = sys.argv[1], [Image.open(p).convert("RGBA") for p in sys.argv[2:]]
H = int(sys.argv[0] and 700)
ims = [i.resize((int(i.width * H / i.height), H)) for i in ims]
s = Image.new("RGB", (sum(i.width for i in ims) + 10 * len(ims), H), (200, 200, 205))
x = 0
for i in ims:
    s.paste(i, (x, 0), i); x += i.width + 10
s.save(out, quality=88); print(out, s.size)
