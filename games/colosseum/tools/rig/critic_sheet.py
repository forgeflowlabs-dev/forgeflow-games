"""python critic_sheet.py <label> [per_sheet=6] [cols=3] [states=fight,verdict]
Critic lane: crops every critic_cast.mjs frame around the fighters (from the projected
foot/head points in log.json), tags it with sim phase + clip, and tiles them into
sheets shots/<label>/_c_<n>.jpg. Also writes _f_<n>.jpg full-frame sheets."""
import sys, os, json
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
label = sys.argv[1]; per = int(sys.argv[2]) if len(sys.argv) > 2 else 6; cols = int(sys.argv[3]) if len(sys.argv) > 3 else 3
states = sys.argv[4].split(",") if len(sys.argv) > 4 else None
d = os.path.join(HERE, "shots", label)
L = json.load(open(os.path.join(d, "log.json")))["log"]
frames = [l for l in L if not l.get("none") and (states is None or l.get("state") in states)]
CW, CH = 620, 500
def crop(l):
    im = Image.open(os.path.join(d, l["tag"] + ".jpg")).convert("RGB")
    s = im.width / l["W"]
    pts = []
    for f in l["f"]:
        if not f["alive"] and l["state"] != "fight" and False: continue
        for key in ("foot", "head"):
            x, y, w = f[key]
            if w > 0 and -300 < x < l["W"] + 300: pts.append((x, y))
    if not pts: return im.resize((CW, int(im.height * CW / im.width))), (0, 0)
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    w = max(x1 - x0 + 220, (y1 - y0 + 160) * CW / CH, 330); h = w * CH / CW
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    box = [int((cx - w / 2) * s), int((cy - h / 2) * s), int((cx + w / 2) * s), int((cy + h / 2) * s)]
    return im.crop(box).resize((CW, CH), Image.LANCZOS), box
def tag(l):
    f = " ".join(f"{x['id'][:10]}:{x['phase']}:{x['hp']}" for x in l["f"])
    c = " | ".join(f"{(a.get('ovr') or a.get('play') or '')}" for a in (l.get("ca") or []) if isinstance(a, dict))
    return f"#{l['tag']} t={l.get('t')} {l['state']}  {f}", c[:110]
n = 0
for i in range(0, len(frames), per):
    grp = frames[i:i + per]; rows = (len(grp) + cols - 1) // cols
    sheet = Image.new("RGB", (CW * cols, (CH + 26) * rows), (20, 20, 20)); dr = ImageDraw.Draw(sheet)
    for j, l in enumerate(grp):
        im, _ = crop(l); x, y = (j % cols) * CW, (j // cols) * (CH + 26)
        sheet.paste(im, (x, y + 26)); a, b = tag(l)
        dr.text((x + 3, y + 1), a[:110], fill=(255, 255, 0)); dr.text((x + 3, y + 13), b, fill=(150, 255, 255))
    out = os.path.join(d, f"_c_{n:02d}.jpg"); sheet.save(out, quality=86); print(out); n += 1
