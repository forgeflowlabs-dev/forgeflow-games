# Finish lane: frames (fin_gif.mjs) -> an animated GIF at a given width, timed by the frames' own timestamps.
# python fin_gif.py <dir> <out.gif> [width=480] [fps_cap=15]
import sys, os, json
from PIL import Image
d, out = sys.argv[1], sys.argv[2]
W = int(sys.argv[3]) if len(sys.argv) > 3 else 480
cap = float(sys.argv[4]) if len(sys.argv) > 4 else 15.0
meta = json.load(open(os.path.join(d, 'f_meta.json')))
keep, last = [], -1e9
for m in meta:
    if m['ts'] - last >= 1.0 / cap - 1e-6: keep.append(m); last = m['ts']
imgs, durs = [], []
for i, m in enumerate(keep):
    im = Image.open(os.path.join(d, m['name'])).convert('RGB')
    im = im.resize((W, int(im.height * W / im.width)), Image.LANCZOS)
    imgs.append(im.quantize(colors=192, method=Image.Quantize.MEDIANCUT))
    nxt = keep[i + 1]['ts'] if i + 1 < len(keep) else m['ts'] + 1.0 / cap
    durs.append(max(20, int(round((nxt - m['ts']) * 1000))))
imgs[0].save(out, save_all=True, append_images=imgs[1:], duration=durs, loop=0, optimize=True)
print(json.dumps({ 'gif': out, 'frames': len(imgs), 'seconds': round(sum(durs) / 1000, 2), 'bytes': os.path.getsize(out), 'size': imgs[0].size }))
