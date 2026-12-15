# v72 critic: contact sheets of the moment strips cut by cc72_live.mjs.
# python cc72_sheet.py <dir> -> <dir>_<strip>_sheet.jpg per strip (4 columns, frame offset in ms printed)
import sys, os, re
from PIL import Image, ImageDraw
d = sys.argv[1]; files = sorted(f for f in os.listdir(d) if f.endswith('.jpg'))
groups = {}
for f in files:
    m = re.match(r'(m\d\d_[a-z_]+?)_(\d\d)_(-?\d+)\.jpg', f)
    if m: groups.setdefault(m.group(1), []).append((int(m.group(2)), int(m.group(3)), f))
for g, fr in groups.items():
    fr.sort(); ims = [Image.open(os.path.join(d, f)) for _, _, f in fr]
    w, h = ims[0].size; s = 480 / w; tw, th = int(w * s), int(h * s); cols = 4; rows = (len(ims) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * th), 'black'); dr = ImageDraw.Draw(sheet)
    for i, (im, (_, ms, f)) in enumerate(zip(ims, fr)):
        x, y = (i % cols) * tw, (i // cols) * th; sheet.paste(im.resize((tw, th)), (x, y)); dr.rectangle([x, y, x + 90, y + 16], fill='black'); dr.text((x + 3, y + 2), f'{ms:+d} ms', fill='yellow')
    out = os.path.normpath(d) + '_' + g + '_sheet.jpg'; sheet.save(out, quality=80); print(out)
