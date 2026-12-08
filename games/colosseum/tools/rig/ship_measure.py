"""python ship_measure.py <run label>... [--out=file.json] [--print=N]
Ship-screen lane: measurements from ship_strip.mjs runs (shots/ship_screen/runs/<label>/rows.json).
 1. DELAYED BLOWS (swing_hold): per held blow, the sim's impact (first ACTIVE frame of that swing),
    the frame the ground fan reached full, the frame the clip reached its damage frame, the fan's fill
    over the hold (it must not move), and the clip time at the impact against the clip's damage frame.
 2. TEMPO: every AI swing's windupT (the spread per bout) and the fan full / clip damage frame against
    the sim's impact for ALL blows.
 3. BLADE-TO-BODY at the hit: the attacker's blade segment (grip->tip) to the target's body axis
    (hips->head) on the hit frame, per move (qa_blade.py's metric), and the target's drawn hips off his
    sim position on that frame (the view's own displacement).
 (planted-foot drift: fix_feet.py on the same run folders)"""
import sys, os, json, math, collections
HERE = os.path.dirname(os.path.abspath(__file__))
labels = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)


def segdist(p1, p2, q1, q2, n=24):
    best = 1e9
    for i in range(n + 1):
        a = [p1[k] + (p2[k] - p1[k]) * i / n for k in range(3)]
        for j in range(n + 1):
            b = [q1[k] + (q2[k] - q1[k]) * j / n for k in range(3)]
            best = min(best, math.dist(a, b))
    return best


def med(v):
    v = sorted(v)
    return v[len(v) // 2] if v else None


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(p * len(v)))] if v else None


out = {"held": [], "tempo": {}, "allblows": [], "blade": collections.defaultdict(list), "feet": collections.defaultdict(list)}
for L in labels:
    d = json.load(open(os.path.join(HERE, "shots", "ship_screen", "runs", L, "rows.json")))
    rows = d["rows"]

    def fr(r, fid):
        for f in r["f"]:
            if f["id"] == fid:
                return f
        return None

    swings = {}
    for i, r in enumerate(rows):
        for e in r["ev"]:
            if e["type"] == "swing" and e.get("move"):
                f = fr(r, e["id"])
                seq = f["seq"] if f else None
                swings[(e["id"], seq)] = {"i": i, "t": r["t"], "ev": e, "hold": None}
            if e["type"] == "swing_hold":
                f = fr(r, e["id"])
                seq = f["seq"] if f else None
                s = swings.get((e["id"], seq))
                if s:
                    s["hold"] = {"i": i, "t": r["t"], "ev": e}
    for (fid, seq), s in swings.items():
        i0 = s["i"]
        fan_full = None
        clip_dmg = None
        act = None
        fills = []
        for j in range(i0, min(len(rows), i0 + 200)):
            f = fr(rows[j], fid)
            if not f or f["seq"] != seq:
                break
            fan = f.get("fan")
            pl = f.get("pl")
            if f["ph"] == "windup":
                if fan and fan.get("state") == "windup":
                    fills.append((rows[j]["t"], fan["progress"]))
                if fan:
                    s["fan_last"] = (rows[j]["t"], fan.get("progress"))
                if pl and clip_dmg is None and pl["ct"] >= pl["dmgT"] - 0.012 and not pl["rb"]:
                    clip_dmg = rows[j]["t"]
            elif f["ph"] == "active":
                act = rows[j]["t"]
                if pl:
                    s["ct_at_impact"] = pl["ct"]
                    s["dmgT"] = pl["dmgT"]
                    s["plan"] = pl["k"]
                if fan:
                    s["fan_at_impact"] = fan.get("progress")
                if clip_dmg is None and pl and pl["ct"] >= pl["dmgT"] - 0.012:
                    clip_dmg = rows[j]["t"]
                break
            else:
                break
        if act is None:
            continue
        rec = {"label": L, "id": fid, "move": s["ev"].get("move"), "windupT": s["ev"].get("windupT"), "t_swing": s["t"], "t_impact": act,
               "fan_last_windup": None if "fan_last" not in s else {"before_impact": round(act - s["fan_last"][0], 4), "fill": s["fan_last"][1]},
               "clip_dmg_before_impact": None if clip_dmg is None else round(act - clip_dmg, 4),
               "ct_at_impact": s.get("ct_at_impact"), "dmgT": s.get("dmgT"), "plan": s.get("plan"), "fan_at_impact": s.get("fan_at_impact"),
               "unparryable": s["ev"].get("unparryable")}
        if s["hold"]:
            h = s["hold"]["ev"]
            th = s["hold"]["t"]
            during = [p for (t, p) in fills if th + 0.02 <= t <= th + h["extra"] - 0.02]
            rec.update({"held": True, "extra": h["extra"], "at": h["at"], "windupT_new": h["windupT"],
                        "fan_during_hold_min": min(during) if during else None, "fan_during_hold_max": max(during) if during else None,
                        "fan_frames_in_hold": len(during)})
            out["held"].append(rec)
        if fid != "player":
            out["tempo"].setdefault(L + ":" + str(s["ev"].get("move")), []).append(s["ev"].get("windupT"))
        out["allblows"].append(rec)
    for i, r in enumerate(rows):
        for e in r["ev"]:
            if e["type"] not in ("hit", "block", "parry") or not e.get("move") or e["move"] == "kick":
                continue
            A, T = fr(r, e.get("attacker")), fr(r, e.get("target"))
            if not A or not T or "tip" not in A or "grip" not in A or "hips" not in T:
                continue
            dd = round(segdist(A["grip"], A["tip"], T["hips"], T["head"]), 3)
            off = round(math.hypot(T["hips"][0] - T["x"], T["hips"][2] - T["z"]), 3)
            out["blade"][e["type"] + ":" + e["move"] + (":leak" if e.get("leak") else "")].append(
                {"d": dd, "hipsOff": off, "label": L, "t": r["t"], "tph": T["ph"], "treact": T.get("react")})
summ = {"held": out["held"],
        "tempo": {k: {"n": len(v), "min": min(v), "max": max(v), "distinct": len(set(v))} for k, v in out["tempo"].items()}}
ab = out["allblows"]
ff = [x["fan_last_windup"]["fill"] - (1 - x["fan_last_windup"]["before_impact"] / max(0.05, x.get("windupT_new") or x["windupT"] or 0.4)) for x in ab if x.get("fan_last_windup")]
cd = [x["clip_dmg_before_impact"] for x in ab if x["clip_dmg_before_impact"] is not None]
summ["allblows"] = {"n": len(ab), "with_fan": len(ff),
                    "fan_fill_error_last_windup_frame_median": med(ff), "fan_fill_error_max": max(ff, default=None), "fan_fill_error_min": min(ff, default=None),
                    "fan_at_impact_min": min([x["fan_at_impact"] for x in ab if x.get("fan_at_impact") is not None], default=None),
                    "clip_dmg_before_impact_median": med(cd), "clip_dmg_before_impact_max": max(cd, default=None), "clip_dmg_before_impact_min": min(cd, default=None)}
summ["blade"] = {k: {"n": len(v), "median": med([x["d"] for x in v]), "p90": pct([x["d"] for x in v], 0.9), "max": max(x["d"] for x in v),
                     "hipsOff_median": med([x["hipsOff"] for x in v]), "worst": sorted(v, key=lambda x: -x["d"])[:2]}
                 for k, v in sorted(out["blade"].items())}
s = json.dumps(summ, indent=1)
if "out" in opt:
    open(opt["out"], "w").write(s)
print(s[:int(opt.get("print", "12000"))])
