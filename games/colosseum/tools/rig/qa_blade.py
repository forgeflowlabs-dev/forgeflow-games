# python qa_blade.py <dir>...  QA lane: at each sim hit/block/parry, the closest distance between the
# attacker's blade (grip->tip segment) and the target's body axis (hips->head), on the hit frame.
import json, sys, math, collections
def segdist(p1, p2, q1, q2, n=24):
    best = 1e9
    for i in range(n + 1):
        a = [p1[k] + (p2[k] - p1[k]) * i / n for k in range(3)]
        for j in range(n + 1):
            b = [q1[k] + (q2[k] - q1[k]) * j / n for k in range(3)]
            best = min(best, math.dist(a, b))
    return best
res = collections.defaultdict(list)
for D in sys.argv[1:]:
    d = json.load(open(D + "/rows.json")); rows = d["rows"]
    for i, r in enumerate(rows):
        for e in r["ev"]:
            if e["type"] not in ("hit", "block", "parry") or not e.get("move") or e["move"] == "kick": continue
            fa = {f["id"]: f for f in r["f"]}
            A, T = fa.get(e.get("attacker")), fa.get(e.get("target"))
            if not A or not T or "tip" not in A or "grip" not in A or "hips" not in T: continue
            # this frame and the next two drawn frames: the closest approach
            ds = []
            for k in range(0, 3):
                if i + k >= len(rows): break
                fk = {f["id"]: f for f in rows[i + k]["f"]}
                a, t = fk[A["id"]], fk[T["id"]]
                if "tip" in a and "hips" in t: ds.append(round(segdist(a["grip"], a["tip"], t["hips"], t["head"]), 3))
            res[e["type"] + ":" + e["move"] + (":leak" if e.get("leak") else "")].append((ds[0], min(ds), D.split("/")[-1], r["t"]))
for k, v in sorted(res.items()):
    at = sorted(x[0] for x in v); mn = sorted(x[1] for x in v)
    print(f"{k:18s} n={len(v):3d} on-frame median={at[len(at)//2]:.2f} max={at[-1]:.2f} | best-of-3 median={mn[len(mn)//2]:.2f}  worst:", sorted(v, key=lambda x: -x[0])[:2])
