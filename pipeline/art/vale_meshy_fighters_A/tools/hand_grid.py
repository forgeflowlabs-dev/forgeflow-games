import sys, glob
from PIL import Image, ImageDraw
fid, cam, clips, out = sys.argv[1], sys.argv[2], sys.argv[3].split(','), sys.argv[4]
D = f"hands_{fid}"
rows = []
for c in clips:
    ts = sorted({f.split('_')[-3] for f in glob.glob(f"{D}/{c}_*_{cam}_0.png")}, key=float)
    rows += [(c, t) for t in ts]
tw, th = 300, 338
W = Image.new('RGB', (tw*4, th*len(rows))); d = ImageDraw.Draw(W)
for r, (c, t) in enumerate(rows):
    for i, y in enumerate((0, 90, 180, 270)):
        W.paste(Image.open(f"{D}/{c}_{t}_{cam}_{y}.png").convert('RGB').resize((tw, th)), (i*tw, r*th))
        d.text((i*tw+4, r*th+16), f"{c} t{t} y{y}", fill=(255,255,0))
W.save(out, quality=85); print(out, W.size)
