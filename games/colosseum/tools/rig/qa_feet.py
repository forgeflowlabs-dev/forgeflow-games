# python qa_feet.py <dir> [<dir>...]  QA lane: planted-foot drift per contact run.
# A foot is "down" while its ankle (mixamorig*Foot) is below 0.13 m and toe below 0.07 m
# (world y). Drift = max horizontal distance of the ankle from where the run began.
import json, sys, math, collections
allruns = []
for D in sys.argv[1:]:
    d = json.load(open(D + "/rows.json")); rows = [r for r in d["rows"]]
    ys = []; ts = []
    for r in rows:
        for f in r["f"]:
            if f.get("feet"): ys += [f["feet"]["lh"][1], f["feet"]["rh"][1]]; ts += [f["feet"]["lt"][1], f["feet"]["rt"][1]]
    base = sorted(ys)[len(ys) // 20] if ys else 0  # ankle ground height (5th percentile)
    tbase = sorted(ts)[len(ts) // 20] if ts else 0
    st = {}
    for r in rows:
        for f in r["f"]:
            if not f.get("feet"): continue
            for side, ank, toe in (("L", "lh", "lt"), ("R", "rh", "rt")):
                a, t = f["feet"][ank], f["feet"][toe]
                down = a[1] - base < 0.035 and t[1] - tbase < 0.035
                key = (f["id"], side)
                if down:
                    if key not in st: st[key] = {"x": a[0], "z": a[2], "max": 0, "n": 0, "t0": r["t"], "ph": collections.Counter(), "clip": collections.Counter()}
                    s = st[key]; s["n"] += 1
                    s["max"] = max(s["max"], math.hypot(a[0] - s["x"], a[2] - s["z"]))
                    s["ph"][f["ph"] + ":" + str(f.get("mv"))] += 1; s["clip"][str(f.get("clip"))] += 1
                elif key in st:
                    s = st.pop(key)
                    if s["n"] >= 3: allruns.append((D.split("/")[-1], key[0], key[1], s["t0"], s["n"], s["max"], s["ph"].most_common(1)[0][0], s["clip"].most_common(1)[0][0]))
by = collections.defaultdict(list)
for r in allruns: by[r[6].split(":")[0] + ":" + (r[6].split(":")[1] if r[6].split(":")[0] in ("windup", "active", "recover") else "")].append(r[5])
print("runs", len(allruns), "over10cm", sum(1 for r in allruns if r[5] > 0.10))
for k, v in sorted(by.items()):
    v = sorted(v); print(f"{k:22s} n={len(v):4d} median={v[len(v)//2]:.3f} p95={v[int(len(v)*0.95)-1 if len(v)>1 else 0]:.3f} over10={sum(1 for x in v if x>0.10)}")
print("worst:")
for r in sorted(allruns, key=lambda r: -r[5])[:25]: print(r[0], r[1][:12], r[2], "t=%.2f" % r[3], "n=", r[4], "drift %.2f" % r[5], r[6], r[7])
