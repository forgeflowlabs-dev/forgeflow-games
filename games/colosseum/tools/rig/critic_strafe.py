"""python critic_strafe.py <json>  -- planted-foot slide from critic_strafe.js rows (60 Hz).
A foot is planted while min(foot,toe) height < 0.06 m and the toe's vertical speed < 0.15 m/s;
slide = max horizontal travel of the TOE from where it planted, per plant window (>= 4 frames).
Also reports sim ground speed per mode and the leg clip / playback rate in use."""
import sys, json, math, collections
rows = json.load(open(sys.argv[1]))
def windows(seq, foot, toe, keyf):
    out = []; win = None
    for i, r in enumerate(seq):
        y = min(r[foot][1], r[toe][1])
        vy = abs(r[toe][1] - seq[i - 1][toe][1]) * 60 if i else 0
        planted = y < 0.06 and vy < 0.15
        if planted:
            if win is None: win = dict(s=r[toe], n=0, key=keyf(r), t0=r["t"], d=0)
            win["n"] += 1; win["d"] = max(win["d"], math.hypot(r[toe][0] - win["s"][0], r[toe][2] - win["s"][2]))
        else:
            if win and win["n"] >= 4: out.append(win)
            win = None
    if win and win["n"] >= 4: out.append(win)
    return out
for who in ("player", "opp"):
    seq = rows if who == "player" else [dict(r["o"], t=r["t"], mode="ai") for r in rows]
    keyf = (lambda r: f"{r['mode']}|{r['legs']}|{r['ovr']}") if who == "player" else (lambda r: f"ai|{r['legs']}|{r['ovr']}")
    W = windows(seq, "lf", "lt", keyf) + windows(seq, "rf", "rt", keyf)
    g = collections.defaultdict(list)
    for w in W: g[w["key"]].append(w)
    print(f"== {who}")
    for k, ws in sorted(g.items()):
        ds = sorted(w["d"] for w in ws)
        print(f"  {k:60s} plants={len(ds):3d} median={ds[len(ds)//2]:.3f} max={ds[-1]:.3f} >0.10m={sum(1 for x in ds if x > 0.10)}")
modes = collections.defaultdict(list)
for i in range(1, len(rows)):
    r, p = rows[i], rows[i - 1]
    modes[(r["mode"], r["legs"])].append((math.hypot(r["x"] - p["x"], r["z"] - p["z"]) * 60, r["rate"]))
print("== player sim ground speed by mode|leg clip (m/s), loco playback rate")
for k, v in modes.items():
    sp = sorted(x[0] for x in v); rt = [x[1] for x in v if x[1]]
    print(f"  {k}: n={len(v)} speed median={sp[len(sp)//2]:.2f} max={sp[-1]:.2f} rate median={sorted(rt)[len(rt)//2] if rt else None}")
