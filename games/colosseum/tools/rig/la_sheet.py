"""python la_sheet.py <shots dir> <glob> [cols] [width] -> <dir>/_sheet_<tag>.jpg  (lane A contact sheet, file names as labels)"""
import sys, glob, os
from PIL import Image, ImageDraw
d, pat = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
W = int(sys.argv[4]) if len(sys.argv) > 4 else 480
fs = sorted(glob.glob(os.path.join(d, pat)))
ims = [Image.open(f).convert("RGB") for f in fs]
ims = [i.resize((W, int(i.height * W / i.width))) for i in ims]
H = max(i.height for i in ims) + 14
rows = (len(ims) + cols - 1) // cols
sh = Image.new("RGB", (W * cols, H * rows)); dr = ImageDraw.Draw(sh)
for k, (f, i) in enumerate(zip(fs, ims)):
    x, y = (k % cols) * W, (k // cols) * H
    sh.paste(i, (x, y + 14)); dr.text((x + 3, y + 1), os.path.basename(f), fill=(255, 255, 255))
tag = pat.replace("*", "").replace(".jpg", "").strip("_") or "all"
out = os.path.join(d, f"_sheet_{tag}.jpg"); sh.save(out, quality=82); print(out)
