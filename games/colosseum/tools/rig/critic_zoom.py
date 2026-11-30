"""python critic_zoom.py <label> <fighterIdPrefix|all> <tag,tag,...|from-to> [cols=4] [out=name]
Tight per-fighter crops (head-to-foot box from log.json projections, padded) of critic_cast
frames, upscaled to 520 px tall and tiled. Writes shots/<label>/_z_<out>.jpg."""
import sys, os, json
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
label, who, tags = sys.argv[1], sys.argv[2], sys.argv[3]
cols = int(sys.argv[4]) if len(sys.argv) > 4 else 4; outn = sys.argv[5] if len(sys.argv) > 5 else who
d = os.path.join(HERE, "shots", label)
L = {l["tag"]: l for l in json.load(open(os.path.join(d, "log.json")))["log"]}
if "-" in tags and "," not in tags:
    a, b = tags.split("-"); sel = [f"{i:04d}" for i in range(int(a), int(b) + 1)]
else: sel = [t.zfill(4) for t in tags.split(",")]
TH = 520; tiles = []
for t in sel:
    l = L.get(t)
    if not l or l.get("none"): continue
    im = Image.open(os.path.join(d, t + ".jpg")).convert("RGB"); s = im.width / l["W"]
    fs = [f for f in l["f"] if who == "all" or f["id"].startswith(who)]
    for f in fs:
        hx, hy, hw = f["head"]; fx, fy, fw = f["foot"]
        if hw <= 0 or fw <= 0: continue
        h = abs(fy - hy); pad = h * 0.55
        box = [int((min(hx, fx) - h * 0.75) * s), int((hy - pad) * s), int((max(hx, fx) + h * 0.75) * s), int((fy + pad * 0.35) * s)]
        c = im.crop(box); c = c.resize((int(c.width * TH / max(1, c.height)), TH), Image.LANCZOS)
        dr = ImageDraw.Draw(c)
        ca = next((a for a in (l.get("ca") or []) if isinstance(a, dict) and a["id"] == f["id"]), {})
        dr.rectangle([0, 0, c.width, 26], fill=(0, 0, 0))
        dr.text((3, 1), f"#{t} t={l['t']} {f['id'][:12]} {f['phase']} hp{f['hp']}", fill=(255, 255, 0))
        dr.text((3, 13), f"{ca.get('ovr') or ca.get('play')} | legs {ca.get('legs')}"[:90], fill=(150, 255, 255))
        tiles.append(c)
if not tiles: sys.exit("no tiles")
W = max(c.width for c in tiles); rows = (len(tiles) + cols - 1) // cols
sheet = Image.new("RGB", (W * cols, TH * rows), (15, 15, 15))
for i, c in enumerate(tiles): sheet.paste(c, ((i % cols) * W, (i // cols) * TH))
if sheet.width > 2400: sheet = sheet.resize((2400, int(sheet.height * 2400 / sheet.width)), Image.LANCZOS)
out = os.path.join(d, f"_z_{outn}.jpg"); sheet.save(out, quality=88); print(out)
