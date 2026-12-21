"""Review sheet for one look: generated splash + portrait candidates next to the GLB renders (front, face).
usage: python -I review.py <look> -> images/_work/review_<look>.jpg"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
H = Path(__file__).resolve().parent.parent; G = H / "images" / "_work" / "gen"
look = sys.argv[1]
sp = sorted(G.glob(f"{look}_splash_*.png")); po = sorted(G.glob(f"{look}_portrait_*.png"))
tiles = [(p.stem.split("_")[-1] + " splash", Image.open(p).convert("RGB").resize((800, 450))) for p in sp]
tiles += [(p.stem.split("_")[-1] + " portrait", Image.open(p).convert("RGB").resize((450, 450))) for p in po]
for v, box in (("full", (90, 60, 610, 900)), ("face", (0, 0, 700, 900))):
    f = H / "shots" / f"ref_{look}_{v}.png"
    if f.exists():
        im = Image.open(f).convert("RGB").crop(box); tiles.append(("model " + v, im.resize((int(im.width * 450 / im.height), 450))))
W = sum(t[1].width for t in tiles); S = Image.new("RGB", (W, 470), (20, 20, 20)); d = ImageDraw.Draw(S); x = 0
for lab, im in tiles:
    S.paste(im, (x, 20)); d.text((x + 4, 4), lab, fill=(255, 220, 120)); x += im.width
S.save(H / "images" / "_work" / f"review_{look}.jpg", quality=88); print(H / "images" / "_work" / f"review_{look}.jpg")
