"""stitch old | A | B images side by side with labels. usage: python abc_panel.py <out.png> <h> <label=path> ..."""
import sys
from PIL import Image, ImageDraw, ImageFont
out, H = sys.argv[1], int(sys.argv[2]); items = [a.split("=", 1) for a in sys.argv[3:]]
ims = []
for lab, p in items:
    im = Image.open(p).convert("RGB"); w = int(im.width * H / im.height); ims.append((lab, im.resize((w, H))))
W = sum(i.width for _, i in ims) + 6 * (len(ims) - 1)
pan = Image.new("RGB", (W, H + 34), (20, 20, 20)); d = ImageDraw.Draw(pan)
try: ft = ImageFont.truetype("arial.ttf", 22)
except Exception: ft = ImageFont.load_default()
x = 0
for lab, im in ims:
    pan.paste(im, (x, 34)); d.text((x + 8, 5), lab, fill=(240, 240, 240), font=ft); x += im.width + 6
pan.save(out); print(out, pan.size)
