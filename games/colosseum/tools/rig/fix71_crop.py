# v71 fixer: crop sheet. python fix71_crop.py <dir> <out.jpg> <x0,y0,x1,y1 as fractions> <cols> <first> <last> <step>
import sys, os
from PIL import Image, ImageDraw
d, out, box = sys.argv[1], sys.argv[2], [float(x) for x in sys.argv[3].split(",")]
cols, a, b, st = int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6]), int(sys.argv[7])
fs = sorted(f for f in os.listdir(d) if f.endswith(".jpg"))[a:b + 1:st]
ims = []
for f in fs:
    im = Image.open(os.path.join(d, f)); W, H = im.size
    c = im.crop((int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H)))
    ImageDraw.Draw(c).text((4, 4), f, fill=(255, 255, 0)); ims.append(c)
w, h = ims[0].size; rows = (len(ims) + cols - 1) // cols
S = Image.new("RGB", (w * cols, h * rows))
for i, c in enumerate(ims): S.paste(c, ((i % cols) * w, (i // cols) * h))
S.save(out, quality=85); print(out, len(ims), S.size)
