"""python tools/cast/ingame_sheet.py [slug ...]  ->  tools/cast/qc/_ingame_<slug>.jpg

Contact sheet of the in-game bench shots (tools/cast/ingame.mjs shots): one
labelled grid per body, so a whole body's guard / grip / strikes / block /
deaths can be looked at in one image."""
import sys, glob, os
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
QC = os.path.join(HERE, "qc")
ORDER = ["guard", "back", "hand", "hand2", "lefthand", "block", "strafe", "strike_high", "strike_left", "strike_right", "strike_thrust", "dead_front", "dead_behind"]
ids = sys.argv[1:] or sorted({os.path.basename(f)[len("ingame_"):].split("_")[0] for f in glob.glob(os.path.join(QC, "ingame_*.jpg"))})
for sid in ids:
    files = []
    for k in ORDER:
        f = os.path.join(QC, f"ingame_{sid}_{k}.jpg")
        if os.path.exists(f): files.append((k, f))
    if not files: continue
    W, H, cols = 620, 316, 3
    rows = (len(files) + cols - 1) // cols
    sheet = Image.new("RGB", (W * cols, (H + 18) * rows), (0, 0, 0))
    d = ImageDraw.Draw(sheet)
    for i, (k, f) in enumerate(files):
        im = Image.open(f).convert("RGB"); im.thumbnail((W, H))
        x, y = (i % cols) * W, (i // cols) * (H + 18)
        sheet.paste(im, (x, y + 18)); d.text((x + 4, y + 3), f"{sid}  {k}", fill=(255, 255, 255))
    out = os.path.join(QC, f"_ingame_{sid}.jpg")
    sheet.save(out, quality=82); print(out)
