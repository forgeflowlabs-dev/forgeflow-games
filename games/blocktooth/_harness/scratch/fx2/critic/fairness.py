#!/usr/bin/env python
"""Per fight, BOSS-owned tells only: fired / landed / damage, and for every landed tell the escape geometry:
need = shortest walk (m) out of the shape from the titan's position at telegraphStart (titan circle R = 0.42 H),
budget = (windup - 0.35 s reaction) x titanSpeed(H) (config.ts: 3.2 + 1.9 H^0.8; moveSpeed stat NOT included),
moved = titan displacement start -> fire. need <= budget => a walker at 0.35 s could have left."""
import json, math, os, sys
from collections import defaultdict

d = sys.argv[1]
ev = [json.loads(l) for l in open(os.path.join(d, "events.jsonl"), encoding="utf-8") if l.strip()]
spd = lambda H: 3.2 + 1.9 * H ** 0.8


def need_of(sh, x, z, R):
    k = sh["k"]
    if k == "circle":
        return sh["r"] + R - math.hypot(x - sh["x"], z - sh["z"])
    if k == "ring":
        dd = math.hypot(x - sh["x"], z - sh["z"]); o = sh["r1"] + R - dd
        i = dd - (sh["r0"] - R) if sh["r0"] - R > 0 else 1e9
        return min(o, i)
    if k == "lane":
        fx, fz = math.sin(sh["dir"]), math.cos(sh["dir"]); nx, nz = fz, -fx
        dx, dz = x - sh["x"], z - sh["z"]; along = dx * fx + dz * fz; side = dx * nx + dz * nz
        if along < -R or along > sh["len"] + R: return -1
        return min(sh["w"] / 2 + R - abs(side), along + R, sh["len"] + R - along)
    if k == "capsule":
        vx, vz = sh["x1"] - sh["x0"], sh["z1"] - sh["z0"]; L2 = vx * vx + vz * vz
        t = max(0, min(1, ((x - sh["x0"]) * vx + (z - sh["z0"]) * vz) / L2)) if L2 > 1e-9 else 0
        return sh["r"] + R - math.hypot(x - (sh["x0"] + vx * t), z - (sh["z0"] + vz * t))
    if k == "cone":
        dx, dz = x - sh["x"], z - sh["z"]; dd = math.hypot(dx, dz)
        a = math.atan2(dx, dz) - sh["dir"]; a = math.atan2(math.sin(a), math.cos(a))
        side = dd * math.sin(max(0, sh["half"] - abs(a))) + R
        out = sh["r"] + R - dd
        return min(side, out)
    if k == "oval":
        return float("nan")
    return float("nan")


fights, cur = [], None
for e in ev:
    ty = e["type"]
    if ty in ("gateSpawn", "bossSpawn"):
        cur = {"id": e.get("gate") or e.get("boss"), "t0": e["t"], "H": e["H"], "maxHp": e["maxHp"], "E": []}
        fights.append(cur); continue
    if cur is not None and "t1" not in cur:
        cur["E"].append(e)
        if ty in ("gateDefeated", "bossDefeated", "runEnd"):
            cur["t1"] = e["t"]

for f in fights:
    E = f["E"]; st = {}
    print("=" * 96)
    print("FIGHT %s t0 %.1f dur %s H %.2f walk %.1f m/s" % (f["id"], f["t0"], ("%.1f" % (f["t1"] - f["t0"])) if "t1" in f else "-", f["H"], spd(f["H"])))
    tot = defaultdict(lambda: [0, 0])
    for e in E:
        if e["type"] == "telegraphStart" and e.get("owner") == "boss":
            st[e["id"]] = e
        if e["type"] == "telegraphFire" and e.get("owner") == "boss" and e["id"] in st:
            s = st[e["id"]]; key = s.get("bAtk") or "-"
            tot[key][0] += 1
            if e.get("hit"):
                tot[key][1] += 1
                R = 0.42 * s["H"]; sh = s["sh"]
                need = need_of(sh, s["tx"], s["tz"], R)
                budget = max(0, (s["windup"] - 0.35)) * spd(s["H"])
                moved = math.hypot(e["tx"] - s["tx"], e["tz"] - s["tz"])
                hurt = [h for h in E if h["type"] == "titanHurt" and abs(h["t"] - e["t"]) < 0.12]
                dmg = sum(h["dmg"] for h in hurt)
                print("  LANDED %-12s %-7s t+%.1f windup %.2f dmg-spec %.0f hurt %.0f (%.0f%% maxHp) need %.1f m budget %.1f m moved %.1f m  %s" % (
                    key, sh["k"], s["t"] - f["t0"], s["windup"], s.get("dmg") or 0, dmg, 100 * dmg / max(1, s["maxHp"]), need, budget, moved,
                    "FAIR(walkable)" if need <= budget else "TIGHT/UNFAIR"))
    fired = sum(v[0] for v in tot.values()); landed = sum(v[1] for v in tot.values())
    print("  boss tells by attack: %s" % {k: "%d/%d" % (v[1], v[0]) for k, v in sorted(tot.items())})
    print("  BOSS TELLS fired %d landed %d (%.1f%%)" % (fired, landed, 100 * landed / max(1, fired)))
    hurts = [h for h in E if h["type"] == "titanHurt"]
    print("  titan hurt total %.0f (%.0f%% maxHp at spawn), min hp %.0f" % (sum(h["dmg"] for h in hurts), 100 * sum(h["dmg"] for h in hurts) / max(1, f["maxHp"]),
          min([h["hp"] for h in hurts] or [f["maxHp"]])))
    for ty in ("gateRam", "gateReposition", "gateEscalate", "bossStagger"):
        n = [round(x["t"] - f["t0"], 1) for x in E if x["type"] == ty]
        if n: print("  %s x%d at %s" % (ty, len(n), n))
