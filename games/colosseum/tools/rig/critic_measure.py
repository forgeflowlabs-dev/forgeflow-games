"""python critic_measure.py <label> [<label> ...]
Critic lane: offline measurements from critic_cast.mjs --probe (probe.json):
  1. blade on the damage tick: first rendered frame of each ACTIVE phase; angle between
     (blade tip - attacker hips) and (target - attacker) in the ground plane, and the
     blade's own pointing (tip - weapon hand) against the same line.
  2. planted-foot slide: for each foot, windows where the toe/foot is within 6 cm of the
     sand and its vertical speed is small; horizontal travel of the foot during the window,
     grouped by the leg clip (strafe / walk / run / guard ...).
  3. corpses: lowest skinned vertex, kit lowest points (corpses.json).
  4. body overlap: horizontal distance between the two fighters' hips bones per frame."""
import sys, os, json, math
HERE = os.path.dirname(os.path.abspath(__file__))
def ang(a, b):
    d = math.atan2(a[1], a[0]) - math.atan2(b[1], b[0])
    while d > math.pi: d -= 2 * math.pi
    while d < -math.pi: d += 2 * math.pi
    return math.degrees(d)
for label in sys.argv[1:]:
    d = os.path.join(HERE, "shots", label)
    P = json.load(open(os.path.join(d, "probe.json"))); rows = P["rows"]
    print(f"== {label}: {len(rows)} rows, err={P.get('err')}")
    if len(rows) > 2:
        dts = sorted(rows[i + 1]["pt"] - rows[i]["pt"] for i in range(len(rows) - 1))
        print(f"   frame ms median {dts[len(dts)//2]:.1f} p90 {dts[int(len(dts)*.9)]:.1f}")
    # --- 1. damage tick ---
    prev = {}; blows = []
    for r in rows:
        if r["st"] != "fight": prev = {a["id"]: a["ph"] for a in r["a"]}; continue
        for a in r["a"]:
            if a["ph"] == "active" and prev.get(a["id"]) != "active" and "tip" in a and "hips" in a:
                foes = [b for b in r["a"] if b["id"] != a["id"] and b["al"]]
                if not foes: continue
                tgt = min(foes, key=lambda b: math.hypot(b["x"] - a["x"], b["z"] - a["z"]))
                to = (tgt["hips"][0] - a["hips"][0], tgt["hips"][2] - a["hips"][2])
                tipv = (a["tip"][0] - a["hips"][0], a["tip"][2] - a["hips"][2])
                bl = (a["tip"][0] - a["rh"][0], a["tip"][2] - a["rh"][2]) if "rh" in a else tipv
                bl3 = [a["tip"][i] - a["rh"][i] for i in range(3)] if "rh" in a else None
                fwd = (tipv[0] * to[0] + tipv[1] * to[1]) / max(1e-6, math.hypot(*to))
                tip_to_tgt = math.hypot(a["tip"][0] - tgt["hips"][0], a["tip"][2] - tgt["hips"][2])
                elev = math.degrees(math.atan2(bl3[1], math.hypot(bl3[0], bl3[2]))) if bl3 else None
                blows.append(dict(id=a["id"], clip=a.get("ovr"), ovt=a.get("ovt"), t=r["t"], dist=round(math.hypot(*to), 2),
                                  tipAng=round(ang(tipv, to), 1), bladeAng=round(ang(bl, to), 1), bladeElev=round(elev, 1) if elev is not None else None,
                                  tipFwd=round(fwd, 2), tipToTgt=round(tip_to_tgt, 2), tipY=round(a["tip"][1], 2)))
        prev = {a["id"]: a["ph"] for a in r["a"]}
    print(f"   blows on damage tick: {len(blows)}")
    for b in blows: print("    ", b)
    # --- 2. foot slide ---
    slides = {}
    byid = {}
    for r in rows:
        for a in r["a"]: byid.setdefault(a["id"], []).append((r, a))
    for fid, seq in byid.items():
        for foot, toe in (("lf", "lt"), ("rf", "rt")):
            win = None
            for i, (r, a) in enumerate(seq):
                if foot not in a or not a["al"] or r["st"] not in ("fight",): win = None; continue
                y = min(a[foot][1], a[toe][1]) if toe in a else a[foot][1]
                vy = 0
                if i > 0 and foot in seq[i - 1][1]:
                    dt = (r["pt"] - seq[i - 1][0]["pt"]) / 1000
                    vy = abs(a[foot][1] - seq[i - 1][1][foot][1]) / max(dt, 1e-3)
                planted = y < 0.07 and vy < 0.25
                key = (a.get("legs") or "?") + ("+" + a["ovr"].split(":")[0] if a.get("ovr") else "")
                if planted:
                    if win is None: win = dict(start=a[foot], key=key, n=0, t0=r["t"], maxd=0)
                    win["n"] += 1
                    dd = math.hypot(a[foot][0] - win["start"][0], a[foot][2] - win["start"][2])
                    win["maxd"] = max(win["maxd"], dd); win["last"] = (r["t"], key)
                else:
                    if win and win["n"] >= 3: slides.setdefault(win["key"], []).append((round(win["maxd"], 3), fid, foot, win["t0"]))
                    win = None
            if win and win["n"] >= 3: slides.setdefault(win["key"], []).append((round(win["maxd"], 3), fid, foot, win["t0"]))
    print("   planted-foot slide by leg clip (windows >=3 frames): n, median, max, >0.10m count, worst")
    for k, v in sorted(slides.items(), key=lambda kv: -max(x[0] for x in kv[1])):
        s = sorted(x[0] for x in v)
        print(f"     {k:38s} n={len(s):3d} med={s[len(s)//2]:.3f} max={s[-1]:.3f} >0.10={sum(1 for x in s if x > 0.10)} worst={max(v)}")
    # --- 4. overlap ---
    ov = []
    for r in rows:
        if r["st"] != "fight": continue
        al = [a for a in r["a"] if a["al"] and "hips" in a]
        for i in range(len(al)):
            for j in range(i + 1, len(al)):
                h = math.hypot(al[i]["hips"][0] - al[j]["hips"][0], al[i]["hips"][2] - al[j]["hips"][2])
                s = math.hypot(al[i]["x"] - al[j]["x"], al[i]["z"] - al[j]["z"])
                ov.append((round(h, 3), round(s, 3), r["t"], al[i]["id"], al[j]["id"]))
    if ov:
        ov.sort(); print(f"   hips-to-hips (render) min over fight: {ov[:4]}  frames<0.6m={sum(1 for x in ov if x[0]<0.6)} <0.8m={sum(1 for x in ov if x[0]<0.8)} of {len(ov)}")
    cp = os.path.join(d, "corpses.json")
    if os.path.exists(cp):
        for c in json.load(open(cp)):
            for x in c.get("data", []):
                if not x["alive"]: print(f"   corpse {x['id']} ({x['slug']}) at t={c['t']}: lowest skin vertex {x['minY']:+.3f} m, verts<-2cm {x['nBelow2cm']}, <-5cm {x['nBelow5cm']} of {x['n']}; kit lowest {x['kits']}; hips y {x['hips'][1]:.2f} head y {x['head'][1]:.2f}")
