"""python tools/rig/showcase_sheet.py <shots-subdir> [glob=burst_*.jpg] [cols=4] [width=320]
Contact sheet of a showcase burst / tour: shots/<dir>/_sheet.jpg, each tile labelled with its file name."""
import sys, os, glob
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
d = os.path.join(HERE, "shots", sys.argv[1])
pat = sys.argv[2] if len(sys.argv) > 2 else "burst_*.jpg"
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
W = int(sys.argv[4]) if len(sys.argv) > 4 else 320
files = sorted(glob.glob(os.path.join(d, pat)))
if not files: sys.exit("no frames")
ims = []
for f in files:
    im = Image.open(f).convert("RGB"); ims.append((os.path.basename(f), im.resize((W, int(im.height * W / im.width)))))
H = max(im.height for _, im in ims) + 14; rows = (len(ims) + cols - 1) // cols
sheet = Image.new("RGB", (W * cols, H * rows)); dr = ImageDraw.Draw(sheet)
for i, (name, im) in enumerate(ims):
    x, y = (i % cols) * W, (i // cols) * H
    sheet.paste(im, (x, y + 14)); dr.text((x + 3, y + 1), name, fill=(255, 255, 255))
out = os.path.join(d, "_sheet.jpg"); sheet.save(out, quality=82); print(out)
