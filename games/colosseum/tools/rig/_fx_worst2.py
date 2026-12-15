"""python _fx_worst2.py <label> [clipfilter] : fix lane - slide windows > 0.10 m from a critic_cast --probe run, with toe height and speed"""
import json, math, sys, os
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots", sys.argv[1])
P = json.load(open(os.path.join(d, "probe.json"))); rows = P["rows"]
flt = sys.argv[2] if len(sys.argv) > 2 else ""
ids = sorted({a["id"] for r in rows for a in r["a"]})
for id_ in ids:
    seq = [dict(a, t=r["t"], pt=r["pt"], st=r["st"]) for r in rows for a in r["a"] if a["id"] == id_ and r["st"] == "fight" and a.get("al") and "lt" in a]
    for foot, toe in (("lf", "lt"), ("rf", "rt")):
        win = None; out = []
        for i, r in enumerate(seq):
            dtm = (r["pt"] - seq[i - 1]["pt"]) / 1000 if i else 0.016
            y = min(r[foot][1], r[toe][1]); vy = abs(r[toe][1] - seq[i - 1][toe][1]) / max(dtm, 1e-3) if i else 0
            planted = y < 0.06 and vy < 0.15
            if planted:
                if win is None: win = dict(s=r[toe], n=0, i0=i, d=0)
                win["n"] += 1; win["d"] = max(win["d"], math.hypot(r[toe][0] - win["s"][0], r[toe][2] - win["s"][2])); win["i1"] = i
            else:
                if win and win["n"] >= 3: out.append(win)
                win = None
        for w in out:
            a, b = w["i0"], w["i1"]
            if w["d"] > 0.1 and flt in (seq[a].get("legs") or ""):
                ys = [seq[i][toe][1] for i in range(a, b + 1)]; dur = (seq[b]["pt"] - seq[a]["pt"]) / 1000
                print(id_[:8], toe, "t %.2f" % seq[a]["t"], "n", w["n"], "slide %.3f" % w["d"], "speed %.1f" % (w["d"] / max(dur, 1e-3)), "legs", seq[a].get("legs"), "->", seq[b].get("legs"), "ovr", seq[a].get("ovr"), seq[b].get("ovr"), "toe y %.3f..%.3f" % (min(ys), max(ys)), "ph", seq[a].get("ph"))
