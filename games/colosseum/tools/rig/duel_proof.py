"""python duel_proof.py <label> [<label> ...] [--out=duel_onscreen] [--gif=<label>:<from_t>:<to_t>]
Duel-onscreen lane: the proof set from duel_strip.mjs runs. For every verb, done
by the PLAYER and by the AI (for a reaction: suffered by the player / by the AI),
the best real-play window found in the runs becomes a strip of consecutive
frames (every drawn frame, or every 2nd for long windows), each frame tagged with
its sim time and that frame's sim events. Also a contact sheet of all strips
(index) and, with --gif, an animated GIF of a stretch of one run.
Writes shots/<out>/<verb>__<who>.jpg, _contact_sheet.jpg, duel.gif, proof_index.json."""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
labels = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
OUT = os.path.join(HERE, "shots", opt.get("out", "duel_onscreen"))
os.makedirs(OUT, exist_ok=True)
try:
    font = ImageFont.truetype("arial.ttf", 13); big = ImageFont.truetype("arialbd.ttf", 17)
except Exception:
    font = ImageFont.load_default(); big = font

runs = []
for lb in labels:
    meta = json.load(open(os.path.join(HERE, "shots", lb, "rows.json")))
    rows = {r["i"]: r for r in meta["rows"]}
    frames = []
    for it in meta["index"]:
        r = rows.get(it["row"])
        frames.append({"file": os.path.join(HERE, "shots", lb, it["frame"]), "t": it["t"], "ev": (r or {}).get("ev", []), "row": r})
    runs.append({"label": lb, "frames": frames})

def evs(run):
    for k, fr in enumerate(run["frames"]):
        for e in fr["ev"]:
            yield k, e

def who_of(fid):
    return "player" if fid == "player" else "ai"

cands = {}   # (verb, who) -> list of (score, run, k0, k1, note)
def add(verb, who, run, t0, t1, score, note):
    fr = run["frames"]
    k0 = next((k for k, f in enumerate(fr) if f["t"] >= t0), None)
    k1 = next((k for k in range(len(fr) - 1, -1, -1) if fr[k]["t"] <= t1), None)
    if k0 is None or k1 is None or k1 - k0 < 4:
        return
    cands.setdefault((verb, who), []).append((score, run, k0, k1, note))

for run in runs:
    E = list(evs(run))
    for idx, (k, e) in enumerate(E):
        ty, t = e["type"], e.get("st", run["frames"][k]["t"])
        nxt = lambda pred, within=2.5: next(((kk, ee) for kk, ee in E[idx + 1:] if pred(ee) and ee.get("st", 0) - t <= within), (None, None))
        if ty == "swing" and e.get("move"):
            a = e["id"]; mv = e["move"]
            _, out = nxt(lambda x: x.get("attacker") == a and x["type"] in ("hit", "block", "parry", "dodged", "kicked"))
            sc = 2 if out and out["type"] in ("hit", "kicked") else 1 if out else 0
            end = (out["st"] if out else t + e.get("windupT", 0.4) + 0.1) + 0.35
            if mv == "heavy" and not e.get("upgrade"): add("heavy", who_of(a), run, t - 0.1, end, sc, out["type"] if out else "whiff")
            if mv == "heavy" and e.get("upgrade"): add("heavy_by_hold", who_of(a), run, t - e.get("elapsed", 0) - 0.1, end, sc, "upgrade")
            if mv == "thrust": add("thrust", who_of(a), run, t - 0.1, end, sc, out["type"] if out else "whiff")
            if mv == "kick": add("kick", who_of(a), run, t - 0.1, end + 0.2, sc + (1 if out and out.get("guarded") else 0), out["type"] if out else "whiff")
            NOM = {"light": 0.34, "light3": 0.42, "thrust": 0.40, "heavy": 0.75, "kick": 0.30, "riposte": 0.22}
            if not e.get("upgrade") and e.get("windupT", 0) > NOM.get(mv, 0.4) * 1.45:
                add("slow_windup_held_top", who_of(a), run, t - 0.1, end, e["windupT"], f'{mv} windupT {e["windupT"]:.2f}s ' + (out["type"] if out else "whiff"))
            if mv == "light" and (e.get("chain") or 1) == 1:
                # a chain: a second (and third) blow of the same man within the next 1.6 s
                ch = [ee for kk, ee in E[idx + 1:] if ee["type"] == "swing" and ee.get("id") == a and ee.get("st", 0) - t < 1.8 and (ee.get("chain") or 1) >= 2]
                if ch:
                    last = ch[-1]
                    _, o2 = next(((kk, ee) for kk, ee in E if ee.get("attacker") == a and ee["type"] in ("hit", "block", "parry", "dodged") and ee.get("st", 0) >= last["st"]), (None, None))
                    add("light_chain", who_of(a), run, t - 0.1, (o2["st"] if o2 else last["st"] + 0.4) + 0.3, len(ch) * 2 + (1 if o2 else 0), f"{len(ch) + 1} cuts")
        if ty == "parry":
            d = e["target"]
            _, rp = nxt(lambda x: x["type"] == "swing" and x.get("id") == d and x.get("move") == "riposte", 1.2)
            _, ro = nxt(lambda x: x.get("attacker") == d and x["type"] in ("hit", "block", "dodged") , 2.0) if rp else (None, None)
            end = (ro["st"] if ro else (rp["st"] + 0.35 if rp else t + 0.6)) + 0.3
            add("parry_riposte", who_of(d), run, t - 0.45, end, (3 if rp else 0) + (2 if ro and ro["type"] == "hit" else 0) + 1, "riposte " + (ro["type"] if ro else ("thrown" if rp else "none")))
        if ty == "cancel":
            add("feint", who_of(e["id"]), run, t - 0.35, t + 0.5, 1, e.get("move") or "")
        if ty == "parry_miss":
            add("parry_miss", who_of(e["id"]), run, t - 0.3, t + 0.35, 1, "guard tapped on nothing")
        if ty == "refused":
            add("refused_no_breath", who_of(e["id"]), run, t - 0.1, t + 0.6, 1, "")
        if ty == "block":
            add("block", who_of(e["target"]), run, t - 0.45, t + 0.4, 2 if e.get("move") in ("heavy", "light3") else 1, e.get("move") or "")
        if ty == "dodge":
            _, dd = nxt(lambda x: x["type"] == "dodged" and x.get("target") == e["id"], 0.6)
            add("quick_step", who_of(e["id"]), run, t - 0.25, t + 0.6, 3 if dd else 1, (e.get("step") or "") + (" evaded" if dd else ""))
        if ty == "react":
            dur = e.get("t_raw") or 0.5
            kind = e.get("kind")
            if kind in ("flinch", "stagger", "reel", "winded"):
                add("hit_" + kind, who_of(e["id"]), run, t - 0.2, t + min(1.6, dur + 0.35), 2 if kind != "flinch" else 1, e.get("why") or e.get("side") or "")
        if ty == "hit" and e.get("move") == "kick" and not e.get("react"):
            # a kick into a committed wind-up: the sim lets the swing carry through;
            # the view rocks him (jolt + 0.16 m shove)
            add("kicked_in_windup", who_of(e["target"]), run, t - 0.3, t + 0.7, 1, "swing carries through; body rocked")
        if ty == "kicked" and e.get("guarded"):
            add("kicked_open", who_of(e["target"]), run, t - 0.4, t + 1.1, 2, "guard knocked open")
        if ty in ("guard_break", "shield_break"):
            add("guard_break", who_of(e["id"]), run, t - 0.45, t + 1.1, 2 if ty == "guard_break" else 1, ty.replace("_", " "))

VERBS = ["light_chain", "thrust", "heavy", "heavy_by_hold", "slow_windup_held_top", "feint", "kick", "parry_riposte", "parry_miss", "refused_no_breath", "block", "quick_step",
         "hit_flinch", "hit_stagger", "hit_reel", "hit_winded", "kicked_open", "kicked_in_windup", "guard_break"]
made, index = [], []
W = int(opt.get("w", 300))
for verb in VERBS:
    for who in ("player", "ai"):
        c = sorted(cands.get((verb, who), []), key=lambda x: -x[0])
        if not c:
            index.append({"verb": verb, "who": who, "found": False}); continue
        score, run, k0, k1, note = c[0]
        n = k1 - k0 + 1
        step = 1 if n <= 18 else 2 if n <= 36 else 3
        ks = list(range(k0, k1 + 1, step))[:18]
        ims = []
        for k in ks:
            f = run["frames"][k]
            im = Image.open(f["file"]).convert("RGB"); im = im.resize((W, int(im.height * W / im.width)))
            ims.append((im, f))
        cols = min(9, len(ims)); rows_n = (len(ims) + cols - 1) // cols
        H = ims[0][0].height + 30
        sheet = Image.new("RGB", (W * cols, H * rows_n + 30), (16, 12, 8))
        dr = ImageDraw.Draw(sheet)
        title = f"{verb.replace('_', ' ')} - by the {'PLAYER' if who == 'player' else 'AI'}  ({note}; {run['label']}, every {step * 2} sim ticks = {step * 2 / 60 * 1000:.0f} ms)"
        if verb.startswith("hit_") or verb in ("kicked_open", "kicked_in_windup", "guard_break"):
            title = f"{verb.replace('_', ' ')} - suffered by the {'PLAYER' if who == 'player' else 'AI'}  ({note}; {run['label']}, every {step * 2 / 60 * 1000:.0f} ms)"
        dr.text((8, 6), title, fill=(255, 225, 150), font=big)
        for n2, (im, f) in enumerate(ims):
            x, y = (n2 % cols) * W, (n2 // cols) * H + 30
            sheet.paste(im, (x, y))
            ev = " ".join(sorted({(e["type"] + (":" + e["move"] if e.get("move") else "") + (":" + e["kind"] if e.get("kind") else "")) for e in f["ev"] if e["type"] not in ("ridden",)}))[:44]
            dr.text((x + 4, y + im.height + 2), f't={f["t"]:.2f}', fill=(230, 220, 200), font=font)
            if ev: dr.text((x + 4, y + im.height + 15), ev, fill=(255, 190, 90), font=font)
        name = f"{verb}__{who}.jpg"
        sheet.save(os.path.join(OUT, name), quality=86)
        made.append((name, sheet))
        index.append({"verb": verb, "who": who, "found": True, "file": name, "run": run["label"], "t0": run["frames"][k0]["t"], "t1": run["frames"][k1]["t"], "note": note, "frames": len(ims), "stepTicks": step * 2})

# contact sheet: every strip's first 6 frames, one row per strip
if made:
    rows_img = []
    for name, sh in made:
        r = sh.crop((0, 0, min(sh.width, 300 * 6), min(sh.height, 30 + ims[0][0].height + 30)))
        rows_img.append(r.resize((r.width // 2, r.height // 2)))
    Wc = max(r.width for r in rows_img); Hc = sum(r.height for r in rows_img)
    cs = Image.new("RGB", (Wc, Hc), (16, 12, 8)); y = 0
    for r in rows_img:
        cs.paste(r, (0, y)); y += r.height
    cs.save(os.path.join(OUT, "_contact_sheet.jpg"), quality=84)

if "gif" in opt:
    lb, a, b = opt["gif"].split(":"); a, b = float(a), float(b)
    run = next(r for r in runs if r["label"] == lb)
    fr = [f for f in run["frames"] if a <= f["t"] <= b]
    G = []
    for f in fr[::2]:
        im = Image.open(f["file"]).convert("RGB"); im = im.resize((520, int(im.height * 520 / im.width)))
        G.append(im.convert("P", palette=Image.ADAPTIVE, colors=128))
    if G:
        G[0].save(os.path.join(OUT, "duel.gif"), save_all=True, append_images=G[1:], duration=67, loop=0, optimize=True)
        index.append({"gif": "duel.gif", "run": lb, "from": a, "to": b, "frames": len(G), "fps": 15})

json.dump(index, open(os.path.join(OUT, "proof_index.json"), "w"), indent=1)
for i in index:
    print(i)
