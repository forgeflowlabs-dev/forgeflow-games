"""(new-fight lane copy of ship_strip.py: reads/writes shots/new_fight)"""
"""python ship_strip.py <run label> <t0> <t1> <out name> [--step=1] [--w=300] [--cols=8] [--who=<fighter id>] [--title=...]
Ship-screen lane: one proof strip of CONSECUTIVE real-play frames from a ship_strip.mjs run
(shots/ship_screen/runs/<label>/), every `step`-th captured frame between sim times t0..t1.
Each frame is tagged with its sim time, that frame's sim events, and for --who (default: every
AI fighter) his phase, move, and the ground fan's fill (fan%) and the clip time vs its damage frame.
Writes shots/ship_screen/<out name>.jpg."""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
label, t0, t1, name = args[0], float(args[1]), float(args[2]), args[3]
step, W, cols = int(opt.get("step", 1)), int(opt.get("w", 300)), int(opt.get("cols", 8))
who = opt.get("who")
D = os.path.join(HERE, "shots", "new_fight", "runs", label)
meta = json.load(open(os.path.join(D, "rows.json")))
rows = {r["i"]: r for r in meta["rows"]}
try:
    font = ImageFont.truetype("arial.ttf", 12)
    big = ImageFont.truetype("arialbd.ttf", 16)
except Exception:
    font = ImageFont.load_default()
    big = font
sel = [it for it in meta["index"] if t0 - 1e-6 <= it["t"] <= t1 + 1e-6][::step]
if not sel:
    sys.exit("no frames in window")
tiles = []
for it in sel:
    im = Image.open(os.path.join(D, it["frame"])).convert("RGB")
    h = int(im.height * W / im.width)
    im = im.resize((W, h), Image.LANCZOS)
    r = rows.get(it["row"]) or {}
    lines = [f't={it["t"]:.3f}']
    evs = [e["type"] + (":" + e["move"] if e.get("move") else "") + (":" + e["kind"] if e.get("kind") else "") + (":" + e["why"] if e.get("why") else "")
           + (" +%.2fs" % e["extra"] if e.get("extra") else "") + (":guarded" if e.get("guarded") else "") for e in r.get("ev", [])]
    if evs:
        lines.append(", ".join(evs)[:60])
    for f in r.get("f", []):
        if (who and f["id"] != who) or (not who and f["id"] == "player"):
            continue
        s = f'{f["id"][:8]} {f["ph"]}{":" + f["mv"] if f.get("mv") and f["ph"] in ("windup", "active", "recover") else ""}'
        if f.get("fan"):
            s += f' fan {round(100 * f["fan"]["progress"])}%' + (" UNP" if f["fan"].get("unparryable") else "")
        if f.get("pl"):
            s += f' clip {f["pl"]["ct"]:.2f}/{f["pl"]["dmgT"]:.2f}'
        lines.append(s[:60])
    pad = 16 * len(lines) + 4
    tile = Image.new("RGB", (W, h + pad), (18, 14, 10))
    tile.paste(im, (0, 0))
    d = ImageDraw.Draw(tile)
    for k, ln in enumerate(lines):
        d.text((4, h + 2 + 16 * k), ln, fill=(240, 220, 170) if k == 0 else (200, 200, 200), font=font)
    tiles.append(tile)
th = max(t.height for t in tiles)
rowsN = (len(tiles) + cols - 1) // cols
title = opt.get("title", f"{label}  t {t0:.2f}-{t1:.2f}  every {step} captured frame(s) ({meta.get('every', 2) * step} sim ticks)")
sheet = Image.new("RGB", (cols * W, rowsN * th + 26), (10, 8, 6))
ImageDraw.Draw(sheet).text((6, 4), title, fill=(255, 230, 160), font=big)
for k, t in enumerate(tiles):
    sheet.paste(t, ((k % cols) * W, 26 + (k // cols) * th))
out = os.path.join(HERE, "shots", "new_fight", name + ".jpg")
sheet.save(out, quality=84)
print(out, len(tiles), "frames")
