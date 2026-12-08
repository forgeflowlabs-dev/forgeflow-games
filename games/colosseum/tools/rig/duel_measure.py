"""python duel_measure.py <label> [<label> ...] [--json=out.json]
Duel-onscreen lane: what the player would SEE, measured from duel_strip.mjs rows.
 1. BLADE ON TIME: for every swing, the weapon tip's distance to the target's
    chest on the sim's damage tick (the frame whose events carry the hit / block /
    parry / dodged of that swing, else swing time + T), and the frame offset of
    the tip's closest approach around it (0 = on the tick; +-1 frame = one drawn
    frame, i.e. `every` sim ticks).
 2. FOOT GLIDE: each foot's toe point while it is DOWN (toe and ankle both low and
    the toe not lifting), per contiguous contact: the largest horizontal distance
    from where it touched down. Grouped by what the body was doing (the override:
    attack:<move>, hit, stagger, dodge, or base locomotion).
 3. WIND-UP ON SCREEN: frames from the swing event to the tick, vs the sim's T.
"""
import sys, os, json, math
from collections import defaultdict
HERE = os.path.dirname(os.path.abspath(__file__))
labels = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)

def d3(a, b): return math.dist(a, b)
def segseg(p1, q1, p2, q2):
    # closest distance between segments p1-q1 and p2-q2 (3D)
    import itertools
    d1 = [q1[i] - p1[i] for i in range(3)]; d2 = [q2[i] - p2[i] for i in range(3)]; r = [p1[i] - p2[i] for i in range(3)]
    dot = lambda a, b: sum(x * y for x, y in zip(a, b))
    a, e, f = dot(d1, d1), dot(d2, d2), dot(d2, r)
    c, b = dot(d1, r), dot(d1, d2)
    den = a * e - b * b
    s = min(1, max(0, (b * f - c * e) / den)) if den > 1e-9 else 0.0
    t = (b * s + f) / e if e > 1e-9 else 0.0
    if t < 0: t, s = 0.0, min(1, max(0, -c / a)) if a > 1e-9 else 0.0
    elif t > 1: t, s = 1.0, min(1, max(0, (b - c) / a)) if a > 1e-9 else 0.0
    c1 = [p1[i] + d1[i] * s for i in range(3)]; c2 = [p2[i] + d2[i] * t for i in range(3)]
    return math.dist(c1, c2)
def d2(a, b): return math.hypot(a[0] - b[0], a[2] - b[2])

blade, glide = [], defaultdict(list)
for label in labels:
    meta = json.load(open(os.path.join(HERE, "shots", label, "rows.json")))
    rows = [r for r in meta["rows"] if r.get("steps")]
    dt = meta.get("every", 2) / 60
    # -- swings ---------------------------------------------------------------
    for i, r in enumerate(rows):
        for e in r["ev"]:
            if e["type"] != "swing" or not e.get("move"):
                continue
            att = e["id"]
            T = (math.ceil(e["windupT"] * 60 - 1e-6) + 1) / 60 - (e.get("elapsed") or 0)
            t0 = e["st"]
            # the outcome event of this swing
            out, oi = None, None
            for j in range(i, min(len(rows), i + 90)):
                for e2 in rows[j]["ev"]:
                    if e2.get("attacker") == att and e2["type"] in ("hit", "block", "parry", "dodged", "kicked") and e2["st"] >= t0 - 1e-6:
                        out, oi = e2, j; break
                    if e2["type"] == "swing" and e2.get("id") == att and j > i:
                        oi = -1; break
                    if e2["type"] in ("cancel", "react") and e2.get("id") == att and j > i:
                        oi = -1; break
                if out or oi == -1:
                    break
            if out is None:
                continue
            tgt = out.get("target")
            def tipd(row):
                a = next((f for f in row["f"] if f["id"] == att), None)
                b = next((f for f in row["f"] if f["id"] == tgt), None)
                if not a or not b or "tip" not in a or "head" not in b or "hips" not in b or "grip" not in a:
                    return None
                # the blade (grip -> tip) against the body's axis (shin height -> head)
                lo = [b["hips"][0], 0.35, b["hips"][2]]
                return segseg(a["grip"], a["tip"], lo, b["head"])
            dtick = tipd(rows[oi])
            best, bj = 1e9, None
            for j in range(max(0, oi - 6), min(len(rows), oi + 7)):
                v = tipd(rows[j])
                if v is not None and v < best:
                    best, bj = v, j
            a = next((f for f in rows[oi]["f"] if f["id"] == att), {})
            blade.append({ "label": label, "att": att, "move": e["move"], "slot": e.get("slot"), "upgrade": e.get("upgrade"),
                "out": out["type"], "T": round(T, 3), "simTick": round(out["st"] - t0, 3),
                "tipToChestAtTick": round(dtick, 3) if dtick is not None else None,
                "closest": round(best, 3) if bj is not None else None, "closestOffsetFrames": (bj - oi) if bj is not None else None,
                "clip": a.get("clip") })
    # -- foot glide -------------------------------------------------------------
    ids = sorted({f["id"] for r in rows for f in r["f"] if "feet" in f})
    for fid in ids:
        for side in ("l", "r"):
            cur = None
            for r in rows:
                f = next((x for x in r["f"] if x["id"] == fid), None)
                if not f or "feet" not in f or not f.get("alive", True):
                    cur = None; continue
                toe, ank = f["feet"][side + "t"], f["feet"][side + "h"]
                down = toe[1] < 0.035 and ank[1] < 0.14
                what = f.get("ovr") or "base"
                if f.get("ovr") == "attack":
                    what = "attack:" + str(f.get("mv"))
                if down:
                    if cur is None:
                        cur = {"p": toe, "max": 0.0, "what": what, "n": 0, "t": r["t"]}
                    cur["max"] = max(cur["max"], d2(toe, cur["p"]))
                    cur["n"] += 1
                    if what != "base":
                        cur["what"] = what
                else:
                    if cur and cur["n"] >= 3:
                        glide[cur["what"]].append((cur["max"], label, fid, side, cur["t"]))
                    cur = None

print("== BLADE AT THE DAMAGE TICK (blade segment to the target body axis, m: ~0.15-0.2 = on the body; closest approach offset in drawn frames)")
by = defaultdict(list)
for b in blade:
    by[(b["move"], b["out"])].append(b)
for k, v in sorted(by.items()):
    td = [x["tipToChestAtTick"] for x in v if x["tipToChestAtTick"] is not None]
    offs = [x["closestOffsetFrames"] for x in v if x["closestOffsetFrames"] is not None]
    print(f"  {k[0]:8s} {k[1]:7s} n={len(v):3d}  tip@tick median {sorted(td)[len(td)//2] if td else '-'}  max {max(td) if td else '-'}  closest-offset frames {sorted(offs)}  T/sim {[ (x['T'], x['simTick']) for x in v][:4]}")
print("== EVENT -> SOUND -> EFFECT (same drawn frame as the sim event?)")
want = {"hit": ("hit", "hit"), "block": ("block", "block"), "parry": ("~ring", "parry"), "kicked": ("~thud", "kick"), "dodged": ("~whoosh", None), "guard_break": ("shield_break", "guard_break"), "parry_miss": ("~tick", None), "dodge": ("~scuff", None)}
order = defaultdict(lambda: [0, 0, 0])
for label in labels:
    meta = json.load(open(os.path.join(HERE, "shots", label, "rows.json")))
    for r in meta["rows"]:
        if "sfx" not in r: continue
        for e in r["ev"]:
            if e["type"] in want:
                snd, fx = want[e["type"]]
                o = order[e["type"]]; o[0] += 1
                if e["type"] == "hit" and e.get("move") == "kick": snd = "~thud"; fx = None
                if snd in r["sfx"]: o[1] += 1
                if fx is None or fx in r.get("fx", []): o[2] += 1
for k, (n, s1, f1) in sorted(order.items()):
    print(f"  {k:12s} n={n:3d}  sound in the same frame {s1}/{n}   effect in the same frame {f1}/{n}")
print("== PLANTED-FOOT DRIFT per contact (m), by what the body was doing")
summary = {}
for k, v in sorted(glide.items()):
    xs = sorted(x[0] for x in v)
    p95 = xs[min(len(xs) - 1, int(len(xs) * 0.95))]
    summary[k] = {"n": len(xs), "median": round(xs[len(xs) // 2], 3), "p95": round(p95, 3), "max": round(xs[-1], 3), "over10cm": sum(1 for x in xs if x > 0.10)}
    worst = max(v)
    print(f"  {k:16s} n={len(xs):4d} median {xs[len(xs)//2]:.3f}  p95 {p95:.3f}  max {xs[-1]:.3f}  >10cm {summary[k]['over10cm']}  worst {worst[1]} {worst[2]} {worst[3]} t={worst[4]}")
if "json" in opt:
    json.dump({"blade": blade, "glide": summary}, open(opt["json"], "w"), indent=1)
