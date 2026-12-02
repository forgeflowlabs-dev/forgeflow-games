"""python nf_measurements.py
New-fight lane (2026-12-01): gathers the lane's numbers into shots/new_fight/measurements.json.
  roll       every roll measured by nf_roll_measure.py in the proof runs (hips height, foot skid on
             the clip's own foot-down frames, drawn yaw: total turn and fastest turn, end facing off
             the line to the foe, weapon / shield lowest point, drawn-root jump beyond the sim step)
  opening    the summary and per-picture screen positions of every nf_intro.mjs run
  blade      at every landed blow ('hit') in the proof strips: the distance from the attacker's
             weapon tip to his target's body axis (hips -> head segment), per move (m), on the drawn
             frame of the hit (a body is ~0.15-0.2 m in radius: under that the blade is in him)
"""
import os, json, math, glob
HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.join(HERE, "shots", "new_fight", "runs")
out = {"roll": {}, "opening": {}, "blade_to_body_at_hit": {}}
for f in sorted(glob.glob(os.path.join(R, "proof_*", "roll_measure.json"))):
    out["roll"][os.path.basename(os.path.dirname(f))] = json.load(open(f))
for f in sorted(glob.glob(os.path.join(R, "intro_*", "intro.json"))):
    d = json.load(open(f))
    out["opening"][os.path.basename(os.path.dirname(f))] = {
        "summary": {k: v for k, v in d["summary"].items() if k not in ("centre", "sizePx")},
        "pictures": [{k: s.get(k) for k in ("name", "t", "state", "centreX", "spanX", "manPx", "fov", "men")} for s in d["shots"]],
        "errors": d.get("errs", []),
    }

def seg_dist(p, a, b):
    ax, ay, az = a; bx, by, bz = b; px, py, pz = p
    dx, dy, dz = bx - ax, by - ay, bz - az
    L = dx * dx + dy * dy + dz * dz
    t = 0 if L < 1e-9 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / L))
    return math.dist(p, (ax + dx * t, ay + dy * t, az + dz * t))

per = {}
for f in sorted(glob.glob(os.path.join(R, "*", "rows.json"))):
    d = json.load(open(f))
    for r in d.get("rows", []):
        for e in r.get("ev", []):
            if e.get("type") != "hit" or not e.get("move"): continue
            att = next((x for x in r["f"] if x["id"] == e.get("attacker")), None)
            tg = next((x for x in r["f"] if x["id"] == e.get("target")), None)
            if not att or not tg or not att.get("tip") or not tg.get("hips") or not tg.get("head"): continue
            dd = seg_dist(att["tip"], tg["hips"], tg["head"])
            per.setdefault(e["move"], []).append(round(dd, 3))
for mv, xs in sorted(per.items()):
    xs.sort()
    key = mv if mv != "kick" else "kick (the foot strikes: the blade tip is not the contact point; information only)"
    out["blade_to_body_at_hit"][key] = {"n": len(xs), "median_m": xs[len(xs) // 2], "p90_m": xs[min(len(xs) - 1, int(len(xs) * 0.9))], "max_m": xs[-1], "min_m": xs[0]}
dst = os.path.join(HERE, "shots", "new_fight", "measurements.json")
json.dump(out, open(dst, "w"), indent=1)
print(dst)
print(json.dumps(out["blade_to_body_at_hit"], indent=1))
print({k: len(v) for k, v in out["roll"].items()}, list(out["opening"].keys()))
