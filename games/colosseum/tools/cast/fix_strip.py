"""python tools/cast/fix_strip.py <out> [cols=4]  -> tools/cast/qc/_strip_<out>.jpg (tiles of fix_strip.mjs, tagged)"""
import sys, os, json, glob
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__)); name = sys.argv[1]; cols = int(sys.argv[2]) if len(sys.argv) > 2 else 4
d = os.path.join(HERE, "qc", "strip_" + name); info = json.load(open(os.path.join(d, "info.json")))
fs = sorted(glob.glob(os.path.join(d, "[0-9]*.jpg"))); W, H = 600, 306
rows = (len(fs) + cols - 1) // cols; sheet = Image.new("RGB", (W * cols, (H + 16) * rows)); dr = ImageDraw.Draw(sheet)
for i, f in enumerate(fs):
    im = Image.open(f).convert("RGB"); im.thumbnail((W, H)); x, y = (i % cols) * W, (i // cols) * (H + 16)
    sheet.paste(im, (x, y + 16)); r = info[i]
    dr.text((x + 3, y + 2), f"tick {r['tick']} A:{r['a']} {r['ovr']} held:{r['held']} B:{r['b']} {r['bovr']} d={r['dist']} resteps={r['resteps']}"[:98], fill=(255, 255, 0))
out = os.path.join(HERE, "qc", f"_strip_{name}.jpg"); sheet.save(out, quality=84); print(out)
