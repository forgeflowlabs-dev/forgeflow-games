"""quick side-by-side sheet: python sheet.py out.jpg img1 img2 ... (height 700)"""
import sys
from PIL import Image
ims = []
for p in sys.argv[2:]:
    im = Image.open(p)
    if im.mode == "RGBA":
        b = Image.new("RGB", im.size, (214, 214, 218)); b.paste(im, mask=im.split()[3]); im = b
    im = im.convert("RGB"); ims.append(im.resize((int(im.width * 700 / im.height), 700)))
S = Image.new("RGB", (sum(i.width for i in ims) + 10 * len(ims), 700), (255, 255, 255)); x = 0
for i in ims:
    S.paste(i, (x, 0)); x += i.width + 10
S.save(sys.argv[1], quality=88); print(sys.argv[1], S.size)
