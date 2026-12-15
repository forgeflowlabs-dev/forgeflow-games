"""python tools/rig/sheet.py <label> [crop|full] [cols]  ->  shots/<label>/_sheet_<kind>.jpg
Contact sheet of a watch.mjs run, each frame tagged with what the sim said (log.json)."""
import sys, os, json, glob
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
label = sys.argv[1]; kind = sys.argv[2] if len(sys.argv) > 2 else "crop"; cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
d = os.path.join(HERE, "shots", label)
log = json.load(open(os.path.join(d, "log.json"))) if os.path.exists(os.path.join(d, "log.json")) else []
files = sorted(glob.glob(os.path.join(d, f"*_{kind}.jpg")))
if not files: sys.exit("no frames")
W = 470; ims = []
for f in files:
    im = Image.open(f).convert("RGB"); im = im.resize((W, int(im.height * W / im.width))); ims.append(im)
H = ims[0].height + 16; rows = (len(ims) + cols - 1) // cols
sheet = Image.new("RGB", (W * cols, H * rows)); dr = ImageDraw.Draw(sheet)
for i, im in enumerate(ims):
    x, y = (i % cols) * W, (i // cols) * H
    sheet.paste(im, (x, y + 16))
    tag = ""
    if i < len(log): tag = f"{i} t={log[i]['t']} d={log[i]['dist']} " + " ".join(log[i]["fighters"])[:70]
    dr.text((x + 3, y + 2), tag, fill=(255, 255, 255))
out = os.path.join(d, f"_sheet_{kind}.jpg"); sheet.save(out, quality=80); print(out)
