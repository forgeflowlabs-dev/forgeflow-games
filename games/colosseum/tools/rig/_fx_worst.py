"""python _fx_worst.py <strafe json> : fix lane - the planted windows over 0.10 m with toe height/speed, to tell a real slide from a low swing"""
import json, math, sys
rows = json.load(open(sys.argv[1]))
def windows(seq, foot, toe):
    out = []; win = None
    for i, r in enumerate(seq):
        y = min(r[foot][1], r[toe][1])
        vy = abs(r[toe][1] - seq[i - 1][toe][1]) * 60 if i else 0
        planted = y < 0.06 and vy < 0.15
        if planted:
            if win is None: win = dict(s=r[toe], n=0, i0=i, d=0)
            win["n"] += 1; win["d"] = max(win["d"], math.hypot(r[toe][0] - win["s"][0], r[toe][2] - win["s"][2])); win["i1"] = i
        else:
            if win and win["n"] >= 4: out.append(win)
            win = None
    return out
for who in ("player", "opp"):
    seq = rows if who == "player" else [dict(r["o"], t=r["t"], mode="ai") for r in rows]
    for foot, toe in (("lf", "lt"), ("rf", "rt")):
        for w in windows(seq, foot, toe):
            if w["d"] > 0.1:
                a, b = w["i0"], w["i1"]
                ys = [seq[i][toe][1] for i in range(a, b + 1)]
                sp = w["d"] / max(1, b - a) * 60
                print(who, toe, "frames", a, b, "slide %.3f" % w["d"], "speed %.1f m/s" % sp, "legs", seq[a].get("legs"), "->", seq[b].get("legs"), "ovr", seq[a].get("ovr"), "toe y %.3f..%.3f" % (min(ys), max(ys)))
