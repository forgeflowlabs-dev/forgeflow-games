"""python nf_roll_measure.py <run label> [--who=player|<id>|ai] [--json=<out.json>]
New-fight lane (2026-12-01): measures every roll (sim 'dodge' event) in an nf_strip.mjs run
(shots/new_fight/runs/<label>/rows.json, recorded with nf_rec_ext.js), from the press to 0.35 s after
the sim's roll ends:
  hips   lowest / highest hips height (m) and the largest frame-to-frame jump of the hips (pop)
  skid   for each toe / heel point: while it is ON the sand (y < 0.05 m in two consecutive frames) how
         far it moves along the ground - the worst single contact (m) and the worst speed (m/s)
  yaw    the drawn yaw: total turn into the roll (deg), the fastest turn (deg/s, 3-frame window),
         and at the end how far his drawn facing is off the line to his opponent (deg)
  kit    the lowest point of the weapon (tip / grip) and the shield board (m; < 0 = in the sand)
  root   the largest frame-to-frame jump of the drawn root beyond the sim's own step (slide / pop)
"""
import sys, os, json, math
HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith("--")]
opt = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
label = args[0]
who = opt.get("who", "player")
meta = json.load(open(os.path.join(HERE, "shots", "new_fight", "runs", label, "rows.json")))
rows = meta["rows"]

def fighter(r, fid):
    for f in r["f"]:
        if f["id"] == fid: return f
    return None

out = []
for i, r in enumerate(rows):
    for e in r["ev"]:
        if e.get("type") != "dodge": continue
        fid = e["id"]
        if who == "ai" and fid == "player": continue
        if who not in ("ai",) and fid != who: continue
        D = e.get("duration", 0.62)
        t0 = r["t"]
        seg = [x for x in rows[max(0, i - 2):] if t0 - 0.05 <= x["t"] <= t0 + D + 0.35]
        F = [(x["t"], fighter(x, fid), x) for x in seg]
        F = [(t, f, x) for t, f, x in F if f and f.get("feet") and f.get("hips")]
        if len(F) < 5: continue
        hips = [f["hips"][1] for _, f, _ in F]
        pop = max(abs(hips[k] - hips[k - 1]) for k in range(1, len(hips)))
        # skid
        # a foot is ON the sand: inside the roll, where the clip itself has it planted (manifest
        # foot_plants of roll_fwd: left 0.733-0.833 s, right 0.0-0.067 s) and low (< 0.05 m); before
        # and after the roll, low (< 0.03 m) in both frames
        PL = {"l": [(0.0, 0.1), (0.733, 0.833), (1.067, 1.167)], "r": [(0.0, 0.067)]}
        def down(f, key, y):
            if f.get("ovr") == "dodge" and f.get("ct") is not None:
                return y < 0.05 and any(a <= f["ct"] <= b for a, b in PL[key[0]])
            return y < 0.03
        worst, worstV = 0.0, 0.0
        for key in ("lt", "rt", "lh", "rh"):
            run = 0.0
            for k in range(1, len(F)):
                fa, fb = F[k - 1][1], F[k][1]
                a, b = fa["feet"][key], fb["feet"][key]
                dt = max(1e-3, F[k][0] - F[k - 1][0])
                if down(fa, key, a[1]) and down(fb, key, b[1]):
                    d = math.hypot(b[0] - a[0], b[2] - a[2])
                    run += d; worstV = max(worstV, d / dt)
                    worst = max(worst, run)
                else:
                    run = 0.0
        # yaw
        vf = [f.get("vf") for _, f, _ in F]
        ts = [t for t, _, _ in F]
        rate = 0.0
        for k in range(3, len(vf)):
            if vf[k] is None or vf[k - 3] is None: continue
            d = math.atan2(math.sin(vf[k] - vf[k - 3]), math.cos(vf[k] - vf[k - 3]))
            rate = max(rate, abs(math.degrees(d)) / max(1e-3, ts[k] - ts[k - 3]))
        turn = 0.0
        for k in range(1, len(vf)):
            if vf[k] is None or vf[k - 1] is None: continue
            turn = max(turn, abs(math.degrees(math.atan2(math.sin(vf[k] - vf[0]), math.cos(vf[k] - vf[0])))))
        # end facing vs the line to his nearest foe
        tl, fl, xl = F[-1]
        foes = [g for g in xl["f"] if g["id"] != fid and g.get("alive", True)] if fid == "player" else [g for g in xl["f"] if g["id"] == "player"]
        endOff = None
        if foes and fl.get("vf") is not None:
            g = min(foes, key=lambda g: math.hypot(g["x"] - fl["x"], g["z"] - fl["z"]))
            want = math.atan2(g["x"] - fl["x"], g["z"] - fl["z"])
            endOff = abs(math.degrees(math.atan2(math.sin(fl["vf"] - want), math.cos(fl["vf"] - want))))
        # kit
        wl = [f.get("wLow") for _, f, _ in F if f.get("wLow") is not None]
        sl = [f.get("sLow") for _, f, _ in F if f.get("sLow") is not None]
        # drawn root vs the sim's own step, frame to frame
        rj = 0.0
        for k in range(1, len(F)):
            a, b = F[k - 1][1], F[k][1]
            if not a.get("root") or not b.get("root"): continue
            dr = math.hypot(b["root"][0] - a["root"][0], b["root"][2] - a["root"][2])
            ds = math.hypot(b["x"] - a["x"], b["z"] - a["z"])
            rj = max(rj, dr - ds)
        out.append({
            "id": fid, "t": t0, "step": e.get("step"), "dist": e.get("dist"), "duration": D, "frames": len(F),
            "hips_min": round(min(hips), 3), "hips_max": round(max(hips), 3), "hips_pop": round(pop, 3),
            "skid_contact_m": round(worst, 3), "skid_speed_mps": round(worstV, 2),
            "yaw_turn_deg": round(turn, 1), "yaw_rate_max_dps": round(rate, 0), "end_off_foe_deg": None if endOff is None else round(endOff, 1),
            "weapon_low_m": round(min(wl), 3) if wl else None, "shield_low_m": round(min(sl), 3) if sl else None,
            "root_extra_jump_m": round(rj, 3), "lastRoll": fl.get("lastRoll"),
        })
print(json.dumps(out, indent=1))
if opt.get("json"):
    json.dump(out, open(opt["json"], "w"), indent=1)
