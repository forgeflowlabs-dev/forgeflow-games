"""assemble bl_clipsheet frames: python tools/sheet_rows.py <out_prefix> <clip>:<n> ... -> <out_prefix>.jpg"""
import sys, os
from PIL import Image, ImageDraw
pre = sys.argv[1]; rows = [(a.split(":")[0], int(a.split(":")[1])) for a in sys.argv[2:]]
W, H = 210, 280
S = Image.new("RGB", (W * max(n for _, n in rows) + 90, H * len(rows)), (40, 40, 40)); d = ImageDraw.Draw(S)
for r, (c, n) in enumerate(rows):
    d.text((4, r * H + 4), c, fill=(255, 255, 0))
    for i in range(n):
        p = f"{pre}_{c}_{i}.png"
        if os.path.exists(p):
            S.paste(Image.open(p).convert("RGB").resize((W, H)), (90 + i * W, r * H)); os.remove(p)
S.save(pre + ".jpg", quality=85); print(pre + ".jpg", S.size)
