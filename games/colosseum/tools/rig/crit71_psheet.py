# v71 critic: sheet of phone screenshots. python crit71_psheet.py <dir> [first] [count] [cols]
import sys, os
from PIL import Image, ImageDraw
d = sys.argv[1]; a = int(sys.argv[2]) if len(sys.argv) > 2 else 0; n = int(sys.argv[3]) if len(sys.argv) > 3 else 24; cols = int(sys.argv[4]) if len(sys.argv) > 4 else 4
fs = sorted(f for f in os.listdir(d) if f.startswith("s_"))[a:a + n] + (["z_result.jpg"] if os.path.exists(os.path.join(d, "z_result.jpg")) else [])
rows = (len(fs) + cols - 1) // cols
S = Image.new("RGB", (cols * 422, rows * 195))
for i, f in enumerate(fs):
    im = Image.open(os.path.join(d, f)).resize((422, 195)); ImageDraw.Draw(im).text((4, 4), f, fill="yellow"); S.paste(im, ((i % cols) * 422, (i // cols) * 195))
S.save(os.path.join(d, "sheet.jpg")); print(len(fs))
