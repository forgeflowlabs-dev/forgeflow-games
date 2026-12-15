#!/usr/bin/env python
"""Summarise a kcrit run dir: fights, tells, hits, breach tick, UPROAR coverage, camera pump."""
import json, os, sys
from collections import defaultdict, Counter

d = sys.argv[1]
ev = [json.loads(l) for l in open(os.path.join(d, "events.jsonl"), encoding="utf-8") if l.strip()]
cam = [json.loads(l) for l in open(os.path.join(d, "cam.jsonl"), encoding="utf-8") if l.strip()]
drafts = [json.loads(l) for l in open(os.path.join(d, "drafts.jsonl"), encoding="utf-8") if l.strip()] if os.path.exists(os.path.join(d, "drafts.jsonl")) else []

# fights: from gateSpawn/bossSpawn to gateDefeated/bossDefeated
fights = []
cur = None
for e in ev:
    ty = e["type"]
    if ty in ("gateSpawn", "bossSpawn"):
        cur = {"id": e.get("gate") or e.get("boss"), "spawnT": e["t"], "lv0": e["lv"], "rank": e["rank"], "H": e["H"], "ev": [], "hp0": e["hp"], "maxHp": e["maxHp"]}
        fights.append(cur)
        continue
    if cur is not None and "endT" not in cur:
        cur["ev"].append(e)
        if ty in ("gateDefeated", "bossDefeated"):
            cur["endT"] = e["t"]; cur["endTick"] = e["tick"]
        if ty == "runEnd":
            cur["endT"] = e["t"]; cur["runEnd"] = e.get("result")

for f in fights:
    E = f["ev"]
    print("=" * 100)
    print("FIGHT %s  spawn t=%.1f LV%d rank%d H=%.2f  end %s  dur %s" % (
        f["id"], f["spawnT"], f["lv0"], f["rank"], f["H"], f.get("endT"), ("%.1f" % (f["endT"] - f["spawnT"])) if "endT" in f else "-"))
    hurts = [e for e in E if e["type"] == "titanHurt"]
    boss_hurts = [e for e in hurts if e.get("boss")]
    minhp = min([f["hp0"]] + [e["hp"] for e in E if "hp" in e])
    print("  titan HP min %.0f / %.0f (%.0f%%); hurt events %d, total dmg %.0f (%.0f%% of max)" % (
        minhp, f["maxHp"], 100 * minhp / max(1, f["maxHp"]), len(hurts), sum(e["dmg"] for e in hurts), 100 * sum(e["dmg"] for e in hurts) / max(1, f["maxHp"])))
    by = defaultdict(lambda: [0, 0.0, 0.0])
    for e in hurts:
        k = (e.get("bAtk") or "-", e.get("src"))
        by[k][0] += 1; by[k][1] += e["dmg"]; by[k][2] = max(by[k][2], e["dmg"] / max(1, e["maxHp"]))
    for k, v in sorted(by.items(), key=lambda kv: -kv[1][1]):
        print("    hurt by atk=%-14s src=%-10s n=%3d dmg=%7.1f max single %.0f%%" % (k[0], k[1], v[0], v[1], 100 * v[2]))
    atks = Counter(e["attack"] for e in E if e["type"] == "bossAttack")
    print("  attacks:", dict(atks))
    ts = {}
    for e in E:
        if e["type"] == "telegraphStart" and e.get("owner") != "titan":
            ts[e["id"]] = e
    fires = [e for e in E if e["type"] == "telegraphFire" and e.get("owner") != "titan"]
    tel = defaultdict(lambda: [0, 0, 9e9, 0.0])
    for e in fires:
        k = (e.get("bAtk") or "-", e.get("shape"))
        tel[k][0] += 1; tel[k][1] += 1 if e.get("hit") else 0
        w = e.get("windup") or (ts.get(e["id"], {}).get("windup"))
        if w:
            tel[k][2] = min(tel[k][2], w); tel[k][3] = max(tel[k][3], w)
    for k, v in sorted(tel.items()):
        print("    tells atk=%-14s shape=%-8s fired %3d landed %3d (%.0f%%) windup %.2f-%.2f s" % (k[0], k[1], v[0], v[1], 100 * v[1] / max(1, v[0]), v[2] if v[2] < 9e9 else 0, v[3]))
    tot = sum(v[0] for v in tel.values()); hit = sum(v[1] for v in tel.values())
    print("  TELLS total fired %d landed %d (%.0f%%)" % (tot, hit, 100 * hit / max(1, tot)))
    st = [e for e in E if e["type"] == "bossStagger"]
    ph = [(e["t"], e.get("phase")) for e in E if e["type"] == "bossPhase"]
    print("  staggers %d at %s; phases %s" % (len(st), [round(e["t"] - f["spawnT"], 1) for e in st], [(round(t - f["spawnT"], 1), p) for t, p in ph]))
    esc = [(e["type"], round(e["t"] - f["spawnT"], 1), e.get("level")) for e in E if e["type"] in ("gateEscalate", "gateReposition", "gateRam")]
    if esc:
        print("  hunt/escalate:", esc)
    lv = [e for e in E if e["type"] == "levelUp"]
    print("  levelUps during fight: %d" % len(lv))
    ult = [e for e in E if e["type"] == "ultFire"]
    for u in ult:
        # boss hp change within 2.5 s
        after = [e for e in E if e.get("bHp") is not None and u["t"] < e["t"] <= u["t"] + 2.5]
        print("  UPROAR at +%.1f r=%.1f boss dist %s m  bHp %.3f -> %s" % (u["t"] - f["spawnT"], u.get("r") or 0, u.get("bDm"), u.get("bHp") or -1, after[-1]["bHp"] if after else "?"))
    kill = [e for e in E if e["type"] in ("gateDefeated", "bossDefeated")]
    if kill:
        k = kill[0]
        same = [e["type"] + ("(%s)" % e.get("rank") if e["type"] == "rankUp" else "") for e in ev if e["tick"] == k["tick"]]
        print("  KILL tick %s t=%.2f: same-tick events %s" % (k["tick"], k["t"], same))
        nxt = [e for e in ev if k["tick"] < e["tick"] <= k["tick"] + 3 and e["type"] in ("rankUp", "finale", "alert")]
        print("  next 3 ticks:", [(e["type"], e.get("rank") or e.get("key") or e.get("on")) for e in nxt])
    fc = [c for c in cam if c[3] == f["id"] and f["spawnT"] <= c[0] <= f.get("endT", 1e9)]
    if fc:
        ds = [c[1] for c in fc]
        # legs: direction reversals with swing > 8 % of the median distance
        med = sorted(ds)[len(ds) // 2]
        legs = 0; last_ext = ds[0]; direction = 0
        for x in ds[1:]:
            if direction >= 0 and x < last_ext - 0.08 * med:
                if direction == 1: legs += 1
                direction = -1; last_ext = x
            elif direction <= 0 and x > last_ext + 0.08 * med:
                if direction == -1: legs += 1
                direction = 1; last_ext = x
            else:
                last_ext = max(last_ext, x) if direction >= 0 else min(last_ext, x)
        dur = fc[-1][0] - fc[0][0]
        print("  CAMERA d min %.1f med %.1f max %.1f (max/min %.2f); swing reversals >8%% med: %d over %.0f s (%.2f per 10 s)" % (
            min(ds), med, max(ds), max(ds) / max(1e-3, min(ds)), legs, dur, 10 * legs / max(1, dur)))

print("=" * 100)
ups = [e for e in ev if e["type"] == "rankUp"]
print("rankUps:", [(e["rank"], round(e["t"], 1), e["tick"]) for e in ups])
locks = [e for e in ev if e["type"] == "gateLocked"]
print("locks:", [(e.get("slot"), round(e["t"], 1), e["lv"], e.get("capped")) for e in locks])
ends = [e for e in ev if e["type"] == "runEnd"]
print("runEnd:", [(e.get("result"), e["t"]) for e in ends])
fin = [e for e in ev if e["type"] == "finale"]
print("finale:", [(e.get("on"), e["t"], e["tick"]) for e in fin])
evo = [x for x in drafts if any(str(c).startswith("evo_") for c in x["offer"])]
print("drafts %d; evolution offered in %d: %s" % (len(drafts), len(evo), [(x["lv"], x["offer"]) for x in evo][:6]))
hints = sum(1 for x in drafts if x.get("hint"))
print("drafts with COMPLETES/TOWARD hints: %d" % hints)
alerts = Counter(e.get("key") for e in ev if e["type"] == "alert")
print("alerts:", dict(alerts))
