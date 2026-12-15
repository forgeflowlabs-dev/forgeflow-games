"""python nf_proof.py — new-fight lane (2026-12-01): composes the proof sheets in shots/new_fight/
from the lane's held real-play captures (shots/new_fight/runs/*): every picture is a frame the game
drew from the player's camera (the side view is marked as such), tagged with its sim time.
  roll_player_<dir>.jpg, roll_scutum_<dir>.jpg   consecutive frames of each roll (bare; scutum + armour)
  roll_ai_v1.jpg, roll_side_back.jpg             an AI's roll; a side view of one
  opening_<bout>_<desk|phone>.jpg                the opening shot, a picture every 0.3 s, entry -> fight
  unparryable_sweep_roll.jpg                     the giant's violet fan and the back roll that clears it
  tutorial_lessons.jpg                           the frame each of the eight lessons is passed on
"""
import os, json, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "shots", "new_fight")
R = os.path.join(OUT, "runs")
try:
    font = ImageFont.truetype("arial.ttf", 13); big = ImageFont.truetype("arialbd.ttf", 17)
except Exception:
    font = big = ImageFont.load_default()

def sheet(items, name, title, w=320, cols=8):
    """items: [(path, caption)]"""
    if not items: print("nothing for", name); return
    ims = [Image.open(p).convert("RGB") for p, _ in items]
    s = w / ims[0].width; h = int(ims[0].height * s); cap = 34
    rows = (len(ims) + cols - 1) // cols
    S = Image.new("RGB", (cols * w, 30 + rows * (h + cap)), (14, 12, 10))
    D = ImageDraw.Draw(S); D.text((8, 6), title, fill=(255, 225, 160), font=big)
    for i, (im, (_, c)) in enumerate(zip(ims, items)):
        x, y = (i % cols) * w, 30 + (i // cols) * (h + cap)
        S.paste(im.resize((w, h)), (x, y))
        for k, line in enumerate(c.split("\n")[:2]): D.text((x + 4, y + h + 2 + k * 15), line, fill=(235, 230, 220), font=font)
    p = os.path.join(OUT, name + ".jpg"); S.save(p, quality=82); print(p, len(items))

def strip_rows(label):
    d = json.load(open(os.path.join(R, label, "rows.json")))
    rows = {r["i"]: r for r in d["rows"]}
    return d, rows

def roll_sheets(label, who, prefix, title, step=1, dirs_name=True):
    d, rows = strip_rows(label)
    evs = []
    for x in d["index"]:
        r = rows.get(x["row"]);
        if not r: continue
        for e in r["ev"]:
            if e.get("type") == "dodge" and (e.get("id") == who or (who == "ai" and e.get("id") != "player")):
                evs.append((x["t"], e))
    seen = {}
    for t0, e in evs:
        key = e.get("step")
        # one sheet per direction (side rolls: by the director's mode order, left first)
        n = seen.get(key, 0); seen[key] = n + 1
        if n > 0 and key != "side": continue
        if key == "side" and n > 1: continue
        tag = key if key != "side" else ("left" if n == 0 else "right")
        items = []
        for x in d["index"][::step]:
            if t0 - 0.07 <= x["t"] <= t0 + e.get("duration", 0.62) + 0.3:
                r = rows.get(x["row"]); f = next((q for q in r["f"] if q["id"] == e["id"]), None) if r else None
                cap = f"t={x['t']:.3f}  {e['id'][:12]} {f['ph'] if f else ''}"
                if f and f.get("ct") is not None and f.get("ovr") == "dodge": cap += f"  clip {f['ct']:.2f}"
                if f and f.get("hips"): cap += f"\nhips {f['hips'][1]:.2f} m"
                if f and f.get("sLow") is not None: cap += f"  board low {f['sLow']:+.2f} m"
                items.append((os.path.join(R, label, x["frame"]), cap))
        sheet(items, f"{prefix}_{tag}", f"{title}: roll {tag} (dist {e.get('dist')} m, {e.get('duration')} s), consecutive frames every {d['every']} sim ticks", w=300, cols=8)
        if who == "ai": break

roll_sheets("proof_roll_bare", "player", "roll_player", "Player, bare (t2), player's camera")
roll_sheets("proof_roll_scutum", "player", "roll_scutum", "Player in scutum + galea, lorica, ocreae, manica (t2), player's camera")
roll_sheets("proof_roll_ai", "ai", "roll_ai_v1", "AI roll (v1 secutor), player's camera")
roll_sheets("proof_roll_side", "player", "roll_side", "SIDE VIEW (diagnostic lens square to the line), player's roll")

# opening shots
for b in ["v1", "c3", "t3", "j1"]:
    for tag, sz in [("desk", "1536x798"), ("phone", "844x390")]:
        lab = f"intro_{b}_{sz}"
        p = os.path.join(R, lab, "intro.json")
        if not os.path.exists(p): continue
        d = json.load(open(p))
        items = []
        for s in d["shots"]:
            cap = f"t={s['t']:.2f} {s['state']}  fov {s.get('fov')}"
            if s.get("centreX") is not None: cap += f"\ncentre x {s['centreX']:.2f}  span {s['spanX']:.2f}  man px {s.get('manPx')}"
            items.append((os.path.join(R, lab, s["name"]), cap))
        S = d["summary"]
        sheet(items, f"opening_{b}_{tag}", f"Opening shot {b} at {sz}: every 0.3 s from the bout's first frame to the first FIGHT frame. Lens: max fov step {S['maxFovStep']} deg/frame, max yaw step {S['maxYawStepDeg']} deg, player off screen {S['playerOff']} of {S['frames']} frames, a man under the intro card {S['underCard']} of {S['cardFrames']}", w=330 if tag == "desk" else 300, cols=6)

# the giant's sweep and the back roll that clears it
d, rows = strip_rows("proof_sweep_roll")
items = []
for x in d["index"]:
    if 13.2 <= x["t"] <= 14.4:
        r = rows.get(x["row"]); o = next((q for q in r["f"] if q["id"] != "player"), None) if r else None
        cap = f"t={x['t']:.3f} " + " ".join(x["ev"])
        if o and o.get("fan"): cap += f"\nminotaur {o['ph']}:{o['mv']} fan {int(100 * (o['fan'].get('progress') or 0))}% {'UNPARRYABLE' if o['fan'].get('unparryable') else ''}"
        items.append((os.path.join(R, "proof_sweep_roll", x["frame"]), cap))
sheet(items[::2], "unparryable_sweep_roll", "m1: the minotaur's blow (violet fan = cannot be parried) and the player's back roll on the read that clears it ('dodged'); player's camera", w=330, cols=6)

# the tutorial: the frame each lesson is passed on (by its own event)
d, rows = strip_rows("proof_tutorial")
need = [("cut", lambda e: e.get("type") == "hit" and e.get("attacker") == "player"),
        ("chain", lambda e: e.get("type") == "swing" and e.get("id") == "player" and (e.get("chain") or 1) >= 2 and e.get("move") != "kick"),
        ("guard", lambda e: e.get("type") == "block" and e.get("target") == "player"),
        ("parry", lambda e: e.get("type") == "parry" and e.get("target") == "player"),
        ("kick", lambda e: e.get("type") == "kicked" and e.get("attacker") == "player"),
        ("roll", lambda e: e.get("type") == "dodged" and e.get("target") == "player"),
        ("heavy", lambda e: e.get("type") == "swing" and e.get("id") == "player" and e.get("move") == "heavy"),
        ("finish", lambda e: e.get("type") == "death")]
items = []
t_first = d["index"][0]["t"]
items.append((os.path.join(R, "proof_tutorial", d["index"][min(30, len(d["index"]) - 1)]["frame"]), f"t={d['index'][min(30, len(d['index']) - 1)]['t']:.2f}  lesson 1: measure (walk in)"))
blocks = 0; chains = 0
for name, test in need:
    hit = None
    for x in d["index"]:
        r = rows.get(x["row"])
        if not r: continue
        for e in r["ev"]:
            if test(e):
                if name == "guard":
                    blocks += 1
                    if blocks < 3: continue
                if name == "chain":
                    chains += 1
                    if chains < 2: continue
                hit = x; break
        if hit: break
    if hit:
        k = d["index"].index(hit); pick = d["index"][min(len(d["index"]) - 1, k + 2)]
        items.append((os.path.join(R, "proof_tutorial", pick["frame"]), f"t={pick['t']:.2f}  lesson passed: {name}"))
sheet(items, "tutorial_lessons", "t1, the tutorial by real key presses: the frame each lesson is passed on (measure, cut, chain, guard x3, parry, kick a held guard, roll aside, heavy; then the finish)", w=420, cols=5)
