"""Review sheet of raw tries next to the look's GLB render. usage: python -I review.py <look> [<look>...] -> shots/_review.jpg"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent; R = P / "images" / "_raw"
rows = []
for look in sys.argv[1:]:
    ims = [P / "build" / "_ref" / f"{look}_full.png"] + sorted(R.glob(f"{look}_portrait_*.png")) + sorted(R.glob(f"{look}_splash_*.png")) + sorted(R.glob(f"{look}_icon_*.png"))
    rows.append((look, ims))
H = 380; W = 2200
S = Image.new("RGB", (W, H * len(rows)), (20, 20, 20)); d = ImageDraw.Draw(S)
for r, (look, ims) in enumerate(rows):
    x = 0
    for p in ims:
        im = Image.open(p).convert("RGB"); im.thumbnail((700, H - 20)); S.paste(im, (x, r * H + 18)); d.text((x + 4, r * H + 2), p.stem, fill=(255, 230, 120)); x += im.width + 6
S.save(P / "shots" / "_review.jpg", quality=88); print(S.size)
