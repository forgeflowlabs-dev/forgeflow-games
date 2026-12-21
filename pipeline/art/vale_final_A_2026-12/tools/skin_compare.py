"""Per fighter: rows = base / alt skins, columns = front, back, face crops of the Edge renders (shots/new_<id>_<view>.png)
usage: python -I skin_compare.py <fid> -> shots/_skincmp_<fid>.jpg"""
import sys, json
from pathlib import Path
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent
fid = sys.argv[1]
c = json.load(open(P / "live/catalog_2026.12.2.json", encoding="utf-8"))
ids = [s["id"] for s in c["skins"] if s["fighter"] == fid]
rows = []
for sid in ids:
    ims = []
    for v, box in (("front", (30, 100, 670, 830)), ("back", (30, 100, 670, 830)), ("q34", (30, 100, 670, 830)), ("face", (0, 0, 700, 900))):
        im = Image.open(P / "shots" / f"new_{sid}_{v}.png").convert("RGB").crop(box)
        ims.append(im.resize((int(im.width * 500 / im.height), 500)))
    rows.append((sid, ims))
W = sum(i.width for i in rows[0][1]); S = Image.new("RGB", (W, 500 * len(rows)), (0, 0, 0)); d = ImageDraw.Draw(S)
for r, (sid, ims) in enumerate(rows):
    x = 0
    for i in ims:
        S.paste(i, (x, r * 500)); x += i.width
    d.text((8, r * 500 + 6), sid, fill=(200, 0, 0))
S.save(P / "shots" / f"_skincmp_{fid}.jpg", quality=86); print(P / "shots" / f"_skincmp_{fid}.jpg")
