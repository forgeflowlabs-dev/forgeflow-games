# f3_grid.py (fix-3 lane): contact sheet of f3_clipgrid shots. python f3_grid.py shots/<out>
import glob, os, sys
from PIL import Image, ImageDraw
d = sys.argv[1]
fs = [f for f in sorted(glob.glob(os.path.join(d, '*_*.jpg'))) if not os.path.basename(f).startswith('_')]
clips = sorted(set(os.path.basename(f).rsplit('_', 1)[0] for f in fs))
W, H = 300, 170
s = Image.new('RGB', (W * 5, H * len(clips)))
for r, c in enumerate(clips):
    for k, fr in enumerate(['0', '0.25', '0.5', '0.75', '1']):
        p = os.path.join(d, f'{c}_{fr}.jpg')
        if os.path.exists(p): s.paste(Image.open(p).resize((W, H)), (k * W, r * H))
    ImageDraw.Draw(s).text((4, r * H + 4), c, fill=(255, 0, 0))
s.save(os.path.join(d, '_grid.jpg'))
