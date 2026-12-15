# python fix_feet.py <dir>... [--ankle]   (duel fix lane) planted-foot drift per contact.
# Same contact rule as qa_feet.py (the critic's): a foot is DOWN while its ankle is
# within 3.5 cm of the run's ankle ground level AND its toe within 3.5 cm of the toe
# ground level. Drift = the largest horizontal distance the BALL of the foot (toe
# bone) moves from where it touched down (qa_feet measures the ankle, which also
# moves when a planted foot rolls onto its toes; --ankle reproduces that number).
# Grouped by what the body was doing: phase:move (attack), dodge, stagger, base.
import json, sys, math, collections
use_ankle = "--ankle" in sys.argv
dirs = [a for a in sys.argv[1:] if not a.startswith("--")]
allruns = []
for D in dirs:
    rows = json.load(open(D + "/rows.json"))["rows"]
    ys, ts = [], []
    for r in rows:
        for f in r["f"]:
            if f.get("feet"): ys += [f["feet"]["lh"][1], f["feet"]["rh"][1]]; ts += [f["feet"]["lt"][1], f["feet"]["rt"][1]]
    if not ys: continue
    base = sorted(ys)[len(ys) // 20]; tbase = sorted(ts)[len(ts) // 20]
    st = {}
    for r in rows:
        for f in r["f"]:
            if not f.get("feet"): continue
            for side, ank, toe in (("L", "lh", "lt"), ("R", "rh", "rt")):
                a, t = f["feet"][ank], f["feet"][toe]
                p = a if use_ankle else t
                down = a[1] - base < 0.035 and t[1] - tbase < 0.035
                key = (f["id"], side)
                if down:
                    if key not in st: st[key] = {"x": p[0], "z": p[2], "max": 0, "n": 0, "t0": r["t"], "ph": collections.Counter(), "clip": collections.Counter()}
                    s = st[key]; s["n"] += 1
                    s["max"] = max(s["max"], math.hypot(p[0] - s["x"], p[2] - s["z"]))
                    s["ph"][f["ph"] + ":" + str(f.get("mv"))] += 1; s["clip"][str(f.get("clip"))] += 1
                elif key in st:
                    s = st.pop(key)
                    if s["n"] >= 3: allruns.append((D.replace("\\", "/").split("/")[-1], key[0], key[1], s["t0"], s["n"], s["max"], s["ph"].most_common(1)[0][0], s["clip"].most_common(1)[0][0]))
by = collections.defaultdict(list)
for r in allruns:
    ph, mv = r[6].split(":")
    k = ph + ":" + mv if ph in ("windup", "active", "recover") else ph
    by[k].append(r[5])
print(("ANKLE" if use_ankle else "BALL") + " drift; contacts", len(allruns), "over10cm", sum(1 for r in allruns if r[5] > 0.10))
for k, v in sorted(by.items()):
    v = sorted(v); print(f"{k:22s} n={len(v):4d} median={v[len(v)//2]:.3f} p95={v[min(len(v)-1, int(len(v)*0.95))]:.3f} max={v[-1]:.3f} over10={sum(1 for x in v if x>0.10)}")
print("worst:")
for r in sorted(allruns, key=lambda r: -r[5])[:12]: print(" ", r[0], r[1][:14], r[2], "t=%.2f" % r[3], "n=%d" % r[4], "drift %.2f" % r[5], r[6], r[7])
