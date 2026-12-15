# python qa_mont.py out.jpg cols width img1 img2 ...   (QA lane montage helper)
import sys
from PIL import Image, ImageDraw
out, cols, W = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); fs = sys.argv[4:]
ims = [Image.open(f).convert("RGB") for f in fs]
h = int(W * ims[0].height / ims[0].width)
rows = (len(ims) + cols - 1) // cols
M = Image.new("RGB", (cols * W, rows * h), (0, 0, 0))
d = ImageDraw.Draw(M)
for i, (f, im) in enumerate(zip(fs, ims)):
    x, y = (i % cols) * W, (i // cols) * h
    M.paste(im.resize((W, h)), (x, y))
    d.rectangle([x, y, x + 150, y + 16], fill=(0, 0, 0)); d.text((x + 3, y + 2), f.replace("\\", "/").split("/")[-1], fill=(255, 255, 0))
M.save(out, quality=85)
print(out, M.size)
