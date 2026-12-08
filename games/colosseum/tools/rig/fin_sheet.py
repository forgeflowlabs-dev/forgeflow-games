# Finish lane copy of the critic own_sheet.py: python fin_sheet.py <dir> <out.jpg> [start] [count] [step] [cols] [width] [crop]
# Contact sheet of consecutive burst frames, each labelled with its index and time from the first.
import sys, os, json
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]
start = int(sys.argv[3]) if len(sys.argv) > 3 else 0
count = int(sys.argv[4]) if len(sys.argv) > 4 else 20
step = int(sys.argv[5]) if len(sys.argv) > 5 else 1
cols = int(sys.argv[6]) if len(sys.argv) > 6 else 4
W = int(sys.argv[7]) if len(sys.argv) > 7 else 480
CROP = tuple(int(v) for v in sys.argv[8].split(',')) if len(sys.argv) > 8 else None
files = sorted(f for f in os.listdir(d) if f.endswith('.jpg'))
meta = {}
for f in os.listdir(d):
    if f.endswith('_meta.json'):
        for m in json.load(open(os.path.join(d, f))): meta[m['name']] = m['ts']
sel = files[start:start + count * step:step]
if not sel: sys.exit('no frames')
t0 = meta.get(files[0], 0)
im0 = Image.open(os.path.join(d, sel[0]))
if CROP: im0 = im0.crop(CROP)
H = int(im0.height * W / im0.width)
rows = (len(sel) + cols - 1) // cols
sheet = Image.new('RGB', (cols * W, rows * H), (0, 0, 0))
dr = ImageDraw.Draw(sheet)
for i, f in enumerate(sel):
    im = Image.open(os.path.join(d, f))
    if CROP: im = im.crop(CROP)
    im = im.resize((W, H))
    x, y = (i % cols) * W, (i // cols) * H
    sheet.paste(im, (x, y))
    lab = f"{f.split('_')[-1][:-4]} {meta.get(f, t0) - t0:.2f}s"
    dr.rectangle([x, y, x + 120, y + 16], fill=(0, 0, 0)); dr.text((x + 3, y + 2), lab, fill=(255, 255, 0))
sheet.save(out, quality=85)
print(out, len(sel))
