"""Review sheet for one look: live splash | new splash on row 1, live portrait | new portrait | ref sheet on row 2. usage: review.py <look> [splash_tag] [portrait_tag]"""
import sys
from pathlib import Path
from PIL import Image
H = Path(__file__).resolve().parent.parent
look = sys.argv[1]; st = sys.argv[2] if len(sys.argv) > 2 else "a"; pt = sys.argv[3] if len(sys.argv) > 3 else st
def ld(p, w, h):
    im = Image.open(p).convert("RGB"); im.thumbnail((w, h)); return im
S = Image.new("RGB", (1600, 900), (30, 30, 30))
S.paste(ld(H / f"live/img/{look}_splash_live.webp", 640, 360), (0, 0))
S.paste(ld(H / f"work/gen/{look}_splash_{st}.png", 960, 540), (640, 0))
S.paste(ld(H / f"live/img/{look}_portrait_live.webp", 300, 300), (0, 560))
S.paste(ld(H / f"work/gen/{look}_portrait_{pt}.png", 340, 340), (300, 560))
S.paste(ld(H / f"work/refs/ref_{look}.png", 960, 340), (640, 560))
(H / "shots/review").mkdir(exist_ok=True); S.save(H / f"shots/review/{look}_{st}{pt}.jpg", quality=85)
