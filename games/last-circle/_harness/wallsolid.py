#!/usr/bin/env python
"""wallsolid - can a player walk or shoot through a fence, a yard piece or a landmark that stands in the way?  (owner 2026-12-08: "you missed basic
collisions with the walls around some towns"; r5/walls build). NODE ONLY: no browser, no server, no file in the working copy edited.

    python _harness/wallsolid.py --disk                          # 3 maps x seeds 1, 7, 1234, 2026 (walks + reach: ~40-60 min on a loaded box)
    python _harness/wallsolid.py --disk --plant fence-off        # negative control: a scratch copy of runtime/ whose fences get NO collider -> MUST FAIL
    python _harness/wallsolid.py --disk --plant decor-off        # negative control: the compound yards' dressing all walk-through again -> MUST FAIL

wallsolid_node.mjs builds every (map, seed) with the UNMODIFIED maps.js and measures every STANDING drawn box (see its header). Rows:
  population      every (map, seed) built
  pieces-covered  every judged piece (>= 0.8 m drawn over the ground and >= 1.0 m long, or any fence / yard-dressing / landmark piece >= 0.8 m): no run longer
                  than 0.3 m along its centre line without a collider in its body band, and the collider cover reaches within 0.15 m of its drawn top
  new-kinds       the same, counted for the fence / decor / landmark kinds alone (the pieces this build made solid), with their counts
  fence-hop       every fence piece's collider top <= 1.30 m over the lower ground beside it (the jump apex is 1.38 m: a fence never traps)
  bullets         0 shots of the sim's segment test (K.segmentColliders, the list weapons.js testSegment gets) pass through a judged piece
  walks           the real mover: every fence panel tried is blocked walking at it, crossed with a jump, and every yard / landmark piece tried is blocked
  reach           the bots' nav grid plans into every open point of every fenced ring (3 m lattice) and to every ground loot point inside; one plan per ring
                  walked by the real mover arrives
  loot-in         no loot / chest point inside (0.45 m grown) a solid fence / yard / landmark piece - a point the base commit already had there is reported,
                  not counted, when the piece was solid on the base commit too (fixtures/wallsolid_base.json lootIn)
  query-cost      per build, the collider-hash query (r 1.6) p95 of colliders scanned and of colliders returned <= 1.10 x the base commit's
                  (fixtures/wallsolid_base.json: wallsolid_node.mjs run on the base commit b11685157); the collider count increase is printed
 round 2 (the independent review of the r5/walls build):
  fence-float     every fence piece's drawn bottom <= 0.03 m over the FINAL ground under it (the min across its thickness, sampled every 0.25 m): no board floats
  stick           no collider this build made solid (map.r5Solid) stands more than 0.30 m out of the drawn boxes (the nearest drawn box to every sample of its
                  top and sides above the ground)
  door-clear      no r5Solid collider in the zone 2.0 m out in front of any outside door (+-1.0 m wide, the door's body band)
  in-house        no r5Solid collider overlaps (> 0.05 m both ways) a house box (map.houses aabb) at the house's body band
  loot-clear      every loot / chest point outside the houses keeps >= 0.45 m (horizontal, its band) from every r5Solid collider, and every point within 1.5 m of one
                  is in pickup reach: a standing spot (capsule r 0.45 clear, feet on dry ground) within 1.0 m with an open line from eye height (1.2 m) to it
  bots-paddock    every square ring (paddocks / fields: the gated ones): the bots' own planner (bots.js debugNav().findPathGame, re-planned from where the walker
                  stands, <= 10 plans) walked by the real mover gets from inside the ring to 5 m outside its far side, and back in
  bots-hut        (W10 furn fix5) every maps.js hut: a bot inside (centre + 4 spots 0.5 m off the back wall) with a goal 300 m off (8 headings) on a REPEAT
                  loop-breaker trip: bots.js trapBreak's break-out goal walked by the real mover never stalls inside the hut, and the game's planner then gets it out
                  (plant trap-leg-end: bots.js TRAP_LEG_ALL false -> FAILS)
Plants (a scratch runtime copy; only the plant's own rows count): fence-off (FENCE_SOLID false), decor-off (the yard dressing's `at` never solid), fence-float
(the boards 0.3 m off the ground), fence-early (the panels cut at once, on the generation-time ground: the reviewed bug), fence-fat (fence colliders 1.0 m thick), paddock-sealed (the square rings' gate closed),
loot-noclear (no clearance pass), door-zone-off (no door zone), house-own-only (the ruin stub checks no building).
In plant mode exit 1 = the fault was detected, exit 0 = the gate is blind to it.
Exit 0 pass / 1 fail / 2 could-not-judge (node missing, a build crashed, a row measured nothing).
"""
from __future__ import annotations

import _winapi
import argparse
import concurrent.futures
import json
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

GATE = "wallsolid"
NODE_PROBE = os.path.join(C.HERE, "wallsolid_node.mjs")
BASE_FIX = os.path.join(C.HERE, "fixtures", "wallsolid_base.json")
GAP_MAX, SHORT_MAX, HOP_MAX, COST_MAX = 0.3, 0.15, 1.30, 1.10
FLOAT_MAX, STICK_MAX, LOOT_CLEAR_MIN = 0.03, 0.30, 0.45
NEW_KINDS = ("fence", "decor", "landmark")
# plant: (the one maps.js text replaced, its replacement, the rows that must FAIL)
PLANTS = {
    "fence-off": ("  const FENCE_SOLID = true;", "  const FENCE_SOLID = false;", {"pieces-covered", "new-kinds", "bullets"}),
    "decor-off": ("const sol = solid != null ? solid : stands && dy + h / 2", "const sol = false && stands && dy + h / 2", {"pieces-covered", "new-kinds", "bullets"}),
    "fence-float": ("FENCE_SINK = 0.05, FENCE_STEP", "FENCE_SINK = -0.3, FENCE_STEP", {"fence-float"}),
    "fence-early": ("    fenceJobs.push([x0, z0, x1, z1, h, t, color]);\r\n", "    fenceJobs.push([x0, z0, x1, z1, h, t, color]); buildFences();\r\n", {"fence-float", "fence-hop"}),   # the reviewed bug: cut on the generation-time ground
    "fence-fat": ("const FENCE_COL_T = 0.3, FENCE_HOP", "const FENCE_COL_T = 1.0, FENCE_HOP", {"stick"}),
    "paddock-sealed": ("    addFence(cx - F, cz + F, cx - g / 2, cz + F, h, t, color);\r\n    addFence(cx + g / 2, cz + F, cx + F, cz + F, h, t, color);\r\n",
                       "    addFence(cx - F, cz + F, cx + F, cz + F, h, t, color);\r\n", {"bots-paddock"}),
    "loot-noclear": ("  if (r5Solid.length) {\r\n    const R5 = new Set(r5Solid), lq = [], SIM = W.SIM;", "  if (false) {\r\n    const R5 = new Set(r5Solid), lq = [], SIM = W.SIM;", {"loot-clear"}),
    "door-zone-off": ("      if (x0 < zx1 && x1 > zx0 && z0 < zz1 && z1 > zz0) return true;\r\n    }\r\n    return false;\r\n  }",
                      "      if (false && x0 < zx1 && x1 > zx0 && z0 < zz1 && z1 > zz0) return true;\r\n    }\r\n    return false;\r\n  }", {"door-clear"}),
    "house-own-only": ("      for (const a of bldNear) if (x0 < a[2] + 0.3", "      for (const a of []) if (x0 < a[2] + 0.3", {"in-house"}),
    # (W10 furn fix5) the loop breaker's heading walk tests the wall at the 4 m END point only again (bots.js TRAP_LEG_ALL false: the pre-fix test) -> bots-hut FAILS
    # (a 4th element names the runtime file the edit goes into; default maps.js)
    "trap-leg-end": ("const TRAP_LEG_ALL = true;", "const TRAP_LEG_ALL = false;", {"bots-hut"}, "bots.js"),
}
NODE_TIMEOUT = [7200]


def run_node_jobs(root, maps, seeds, extra, jobs):
    """one node per map (--jobs > 1: the maps in parallel), the results merged"""
    ms = [m for m in maps.split(",") if m]
    if jobs <= 1 or len(ms) < 2:
        return run_node(root, maps, seeds, extra)
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(jobs, len(ms))) as ex:
        docs = list(ex.map(lambda m: run_node(root, m, seeds, extra, tag=m), ms))
    return {"results": [r for d in docs for r in d["results"]]}


def run_node(root, maps, seeds, extra, tag=""):
    out = os.path.join(tempfile.gettempdir(), "lc_wallsolid_%d_%d%s.json" % (os.getpid(), abs(hash(root)) % 100000, ("_" + tag) if tag else ""))
    vendor = os.path.join(C.ROOT, "assets", "vendor", "three")
    cmd = ["node", NODE_PROBE, "--root", root, "--vendor", vendor, "--maps", maps, "--seeds", seeds, "--out", out] + extra
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=NODE_TIMEOUT[0], cwd=C.ROOT)
    except FileNotFoundError:
        raise C.EnvFailure("node is not on PATH")
    except subprocess.TimeoutExpired:
        raise C.EnvFailure("wallsolid_node.mjs still running after %d s" % NODE_TIMEOUT[0])
    if p.returncode != 0 or not os.path.exists(out):
        raise C.EnvFailure("wallsolid_node.mjs exit %s: %s" % (p.returncode, " | ".join((p.stderr or p.stdout or "").strip().splitlines()[-4:])[:600]))
    with open(out, encoding="utf-8") as fh:
        doc = json.load(fh)
    os.remove(out)
    for ln in (p.stderr or "").splitlines():
        if ln.startswith("wallsolid_node "):
            print("  " + ln, flush=True)
    return doc


def scratch_root(plant):
    """a scratch game root: a COPY of runtime/ with the plant's one edit, assets/ a junction to the working copy's (read only)"""
    old, new = PLANTS[plant][:2]
    fname = PLANTS[plant][3] if len(PLANTS[plant]) > 3 else "maps.js"
    dst = tempfile.mkdtemp(prefix="lc_wallsolid_%s_" % plant)
    shutil.copytree(os.path.join(C.ROOT, "runtime"), os.path.join(dst, "runtime"))
    _winapi.CreateJunction(os.path.join(C.ROOT, "assets"), os.path.join(dst, "assets"))
    mp = os.path.join(dst, "runtime", "3d", "royale", fname)
    with open(mp, "rb") as fh:
        src = fh.read().decode("utf-8")
    if src.count(old) != 1:
        drop_scratch(dst)
        raise C.EnvFailure("plant %s: its target text is in %s %d times (expected exactly once): %r" % (plant, fname, src.count(old), old))
    with open(mp, "wb") as fh:
        fh.write(src.replace(old, new).encode("utf-8"))
    return dst


def drop_scratch(d):
    j = os.path.join(d, "assets")
    if os.path.lexists(j):
        os.rmdir(j)                 # removes the junction itself, never what it points at
    shutil.rmtree(d, ignore_errors=True)


def judged(o):
    return (o["L"] >= 1.0 and o["h"] >= 0.8) or (o["k"] != "other" and o["h"] >= 0.8)


def bad_piece(o):
    return o["gap"] > GAP_MAX or o["sTop"] > SHORT_MAX


def main_fn(v, args):
    plant = args.plant
    if plant and plant not in PLANTS:
        raise C.HarnessError("unknown --plant %r (known: %s)" % (plant, ", ".join(sorted(PLANTS))))

    plant_rows = PLANTS[plant][2] if plant else set()

    def chk(name, ok, detail, expect=None):
        if plant and name not in plant_rows:
            v.info(name + " (not counted in plant mode)", detail)
            return ok
        return v.check(name, ok, detail, expect)

    maps, seeds = args.maps, args.seeds
    extra = ["--walk-n", str(args.walk_n)] + (["--no-walk", "--no-reach"] if (plant or args.quick) else [])
    print("%s: working copy%s, maps %s, seeds %s" % (GATE, (" PLANT " + plant) if plant else "", maps, seeds), flush=True)
    if args.from_json:
        with open(args.from_json, encoding="utf-8") as fh:
            doc = json.load(fh)
    elif plant:
        root = scratch_root(plant)
        try:
            doc = run_node_jobs(root, maps, seeds, extra, args.jobs)
        finally:
            drop_scratch(root)
    else:
        doc = run_node_jobs(C.ROOT, maps, seeds, extra, args.jobs)
    base = {}
    if os.path.exists(BASE_FIX):
        with open(BASE_FIX, encoding="utf-8") as fh:
            base = {(b["map"], b["seed"]): b for b in json.load(fh)["builds"]}
    want = [(m, int(s)) for m in maps.split(",") if m for s in seeds.split(",") if s]
    got = {(r["map"], r["seed"]): r for r in doc["results"]}
    errs = ["%s s%d: %s" % (k[0], k[1], got[k]["error"][:200]) for k in want if k in got and "error" in got[k]]
    keys = [k for k in want if k in got and "error" not in got[k]]
    v.data["builds"] = [{"map": k[0], "seed": k[1], "colliders": got[k]["colliders"], "standingByKind": got[k]["standingByKind"], "query": got[k]["query"],
                         "bullets": {x: y for x, y in got[k]["bullets"].items() if x != "ex"}} for k in keys]
    if len(keys) != len(want):
        v.cnj("population", "built %d of %d (map, seed) pairs; errors: %s; missing %s" % (len(keys), len(want), errs, [k for k in want if k not in got]))
        return
    v.check("population", True, "%d builds: %s" % (len(keys), ", ".join("%s s%d" % k for k in keys)), "every build")
    lab = lambda k: "%s s%d" % k  # noqa: E731

    # pieces-covered / new-kinds
    rows, okp, okn, nj, nn, rows_n = [], True, True, 0, 0, []
    for k in keys:
        L = [o for o in got[k]["list"] if judged(o)]
        bad = [o for o in L if bad_piece(o)]
        nj += len(L)
        okp = okp and not bad
        rows.append("%s: %d judged, %d short%s" % (lab(k), len(L), len(bad), (" e.g. " + json.dumps([{q: o[q] for q in ("k", "site", "x", "z", "h", "gap", "sTop")} for o in bad[:3]])) if bad else ""))
        Ln = [o for o in L if o["k"] in NEW_KINDS]
        badn = [o for o in Ln if bad_piece(o)]
        nn += len(Ln)
        okn = okn and not badn
        cnt = {}
        for o in Ln:
            cnt[o["k"]] = cnt.get(o["k"], 0) + 1
        rows_n.append("%s: %s, %d short" % (lab(k), cnt, len(badn)))
    if not nj:
        chk("pieces-covered", None, "no judged piece in any build: the probe saw nothing")
    else:
        chk("pieces-covered", okp, "; ".join(rows), "gap <= %.2f m, top short <= %.2f m" % (GAP_MAX, SHORT_MAX))
    if not nn:
        chk("new-kinds", None, "no fence / yard / landmark piece >= 0.8 m in any build: the probe cannot classify the kinds")
    else:
        chk("new-kinds", okn, "; ".join(rows_n), "every fence / yard / landmark piece >= 0.8 m covered")

    # fence-hop
    rows, okh, nh = [], True, 0
    for k in keys:
        F = [o for o in got[k]["list"] if o["k"] == "fence" and o.get("hop") is not None]
        nh += len(F)
        mx = max([o["hop"] for o in F] or [0])
        over = [o for o in F if o["hop"] > HOP_MAX]
        okh = okh and not over
        rows.append("%s: %d fence pieces, tallest %.2f m%s" % (lab(k), len(F), mx, (" OVER: " + json.dumps(over[:3])) if over else ""))
    chk("fence-hop", (okh if nh else None), "; ".join(rows), "<= %.2f m" % HOP_MAX)

    # fence-float
    rows, okf, nf = [], True, 0
    for k in keys:
        F = [o for o in got[k]["list"] if o["k"] == "fence" and o.get("fl") is not None]
        nf += len(F)
        mx = max([o["fl"] for o in F] or [-9])
        over = [o for o in F if o["fl"] > FLOAT_MAX]
        okf = okf and not over
        rows.append("%s: %d fence pieces, highest bottom %+.3f m over the ground%s" % (lab(k), len(F), mx,
                    (" FLOATING %d e.g. " % len(over) + json.dumps([{q: o.get(q) for q in ("x", "z", "h", "fl", "flAt")} for o in over[:3]])) if over else ""))
    chk("fence-float", (okf if nf else None), "; ".join(rows), "<= %.2f m" % FLOAT_MAX)

    # round 2 rows: stick / door-clear / in-house / loot-clear / bots-paddock (None from a build with no map.r5Solid -> could not judge)
    def r2row(name, fn, expect):
        rows, ok, n = [], True, 0
        for k in keys:
            r = fn(got[k])
            if r is None:
                rows.append("%s: not measured (no map.r5Solid / no data)" % lab(k)); ok = None; continue
            good, cnt, txt = r
            n += cnt
            ok = ok and good if ok is not None else None
            rows.append("%s: %s" % (lab(k), txt))
        chk(name, (ok if n else None), "; ".join(rows), expect)

    def f_stick(r):
        s = r.get("stick")
        if not s:
            return None
        return (s["over030"] == 0 and s["max"] <= STICK_MAX, s["colliders"], "%d colliders, max %.3f m, %d over%s" % (
            s["colliders"], s["max"], s["over030"], (" e.g. " + json.dumps(s["ex"][:3])) if s["over030"] else ""))
    r2row("stick", f_stick, "<= %.2f m" % STICK_MAX)

    def f_door(r):
        d = r.get("doors")
        if not d:
            return None
        return (d["zoneHits"] == 0, d["doors"], "%d outside doors, %d hits%s" % (d["doors"], d["zoneHits"], (" e.g. " + json.dumps(d["zoneEx"][:3])) if d["zoneHits"] else ""))
    r2row("door-clear", f_door, "0 colliders 2.0 m in front of a door")

    def f_house(r):
        d = r.get("doors")
        if not d:
            return None
        nh = d.get("houses", 0)
        return (d["houseHits"] == 0, nh, "%d house boxes, %d hits%s" % (nh, d["houseHits"], (" e.g. " + json.dumps(d["houseEx"][:3])) if d["houseHits"] else ""))
    r2row("in-house", f_house, "0 colliders in a house box")

    def f_loot(r):
        L = r.get("lootClear")
        if not L:
            return None
        ok = L["under045"] == 0 and L["reachOk"] == L["near15"]
        return (ok, L["points"], "%d points, min clearance %s m, %d under %.2f, in reach %d/%d (within 1.5 m), generator %s%s" % (
            L["points"], L["minClear"], L["under045"], LOOT_CLEAR_MIN, L["reachOk"], L["near15"], json.dumps(L.get("stats")),
            "" if ok else " FAILS " + json.dumps({"close": L["ex"][:3], "reach": L["reachFail"][:3]})))
    r2row("loot-clear", f_loot, ">= %.2f m, every near point in reach" % LOOT_CLEAR_MIN)

    def f_bots(r):
        b = r.get("bots")
        if not b:
            return None
        ok = b["ok"] == b["trials"] and not b["noStart"]
        return (ok, b["trials"] + b["noStart"], "%d square rings, %d/%d walks out / in arrived (%d plans)%s" % (
            b["rings"], b["ok"], b["trials"], b["plans"], "" if ok else " FAILS " + json.dumps(b["fails"][:4])))
    r2row("bots-paddock", f_bots, "every ring: out and back in")

    # (W10 furn fix5) bots-hut: every maps.js hut, a bot inside (5 spots) with a goal 300 m off (8 headings) on a REPEAT loop-breaker trip: the break-out goal
    # bots.js trapBreak picks is walked by the real mover (an escape that stalls inside the hut = a goal through a wall), then the game's planner takes it out
    def f_huts(r):
        h = r.get("huts")
        if not h:
            return None                 # no huts section (a bots.js without debugNav().trapBreak): not measured
        if not h["huts"]:
            return (True, 0, "0 huts")  # a build with no hut is judged by the others (the row is could-not-judge when NO build has one)
        ok = h["stalls"] == 0 and h["left"] == h["trials"]
        return (ok, h["trials"], "%d huts, %d/%d out, %d break-out goals, %d stalled inside%s" % (
            h["huts"], h["left"], h["trials"], h["escapes"], h["stalls"], "" if ok else " FAILS " + json.dumps(h["fails"][:4])))
    r2row("bots-hut", f_huts, "every hut start: no break-out goal stalls inside, every walker out")

    # bullets
    rows, okb, ns = [], True, 0
    for k in keys:
        B = got[k]["bullets"]
        ns += B["shots"]
        okb = okb and B["through"] == 0
        rows.append("%s: %d/%d through %s%s" % (lab(k), B["through"], B["shots"], json.dumps(B.get("byKind", {})), (" e.g. " + json.dumps(B["ex"][:3])) if B["through"] else ""))
    chk("bullets", (okb if ns else None), "; ".join(rows), "0 through")

    if plant or args.quick:
        v.info("walks / reach", "not run (plant / --quick)")
    else:
        # walks
        rows, okw, nw = [], True, 0
        for k in keys:
            w = got[k]["walks"]
            if not w:
                okw = None; rows.append("%s: not walked" % lab(k)); continue
            nw += w["fenceTried"] + w["pieceTried"]
            ok = w["fenceBlocked"] == w["fenceTried"] and w["hopCrossed"] == w["hopTried"] and w["pieceBlocked"] == w["pieceTried"]
            okw = okw and ok
            rows.append("%s: fence blocked %d/%d, hop crossed %d/%d, pieces blocked %d/%d%s" % (lab(k), w["fenceBlocked"], w["fenceTried"], w["hopCrossed"], w["hopTried"],
                        w["pieceBlocked"], w["pieceTried"], "" if ok else " FAILS " + json.dumps((w["fenceCrossedOnWalk"] + w["hopFail"] + w["pieceCrossed"])[:4])))
        chk("walks", (okw if nw else None), "; ".join(rows), "all blocked, all hops cross")
        # reach
        rows, okr, nr = [], True, 0
        for k in keys:
            r = got[k]["reach"]
            if not r:
                okr = None; rows.append("%s: not run" % lab(k)); continue
            nr += r["plans"]
            ok = r["planned"] == r["plans"] and r["walked"] == r["walks"] and not r["noStart"]
            okr = okr and ok
            rows.append("%s: %d rings, planned %d/%d, walked %d/%d%s" % (lab(k), r["areas"], r["planned"], r["plans"], r["walked"], r["walks"],
                        "" if ok else " FAILS " + json.dumps({"plan": r["fails"][:3], "walk": r["walkFails"][:3], "noStart": r["noStart"][:3]})))
        chk("reach", (okr if nr else None), "; ".join(rows), "every inside point planned, every ring walked")

    # loot-in
    rows, okl = [], True
    for k in keys:
        LI = got[k]["lootIn"]
        pre = {json.dumps(x["p"]) for x in (base.get(k, {}).get("lootIn") or [])}
        new = [x for x in LI if json.dumps(x["p"]) not in pre]
        okl = okl and not new
        rows.append("%s: %d (%d also on the base commit)%s" % (lab(k), len(LI), len(LI) - len(new), (" NEW " + json.dumps(new[:3])) if new else ""))
    chk("loot-in", okl, "; ".join(rows), "0 new")

    # query-cost
    rows, okq, nq = [], True, 0
    for k in keys:
        q, b = got[k]["query"], base.get(k)
        if not b:
            rows.append("%s: no base reference" % lab(k)); okq = None; continue
        nq += 1
        rs, rr = q["scannedP95"] / max(1, b["query"]["scannedP95"]), q["returnedP95"] / max(1, b["query"]["returnedP95"])
        ok = rs <= COST_MAX and rr <= COST_MAX
        okq = okq and ok
        rows.append("%s: colliders %d -> %d (%+.1f %%), p95 scanned %d -> %d, returned %d -> %d, mean scanned %.1f -> %.1f" % (
            lab(k), b["colliders"], got[k]["colliders"], 100.0 * (got[k]["colliders"] / b["colliders"] - 1), b["query"]["scannedP95"], q["scannedP95"],
            b["query"]["returnedP95"], q["returnedP95"], b["query"]["scannedMean"], q["scannedMean"]))
    chk("query-cost", (okq if nq else None), "; ".join(rows), "p95 <= %.2f x base" % COST_MAX)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None, help="negative control: %s" % ", ".join(sorted(PLANTS)))
    ap.add_argument("--maps", default="ashgrid,isla_viva,deepwood")
    ap.add_argument("--seeds", default="1,7,1234,2026,3,11,12,13,14,99,555,4242")
    ap.add_argument("--jobs", type=int, default=1, help="node processes in parallel (one per map); 1 on a loaded box")
    ap.add_argument("--walk-n", type=int, default=24)
    ap.add_argument("--quick", action="store_true", help="no walks / reach (the coverage, bullets, loot and cost rows only)")
    ap.add_argument("--from-json", default=None, help="judge a saved wallsolid_node.mjs result instead of building")
    ap.add_argument("--node-timeout", type=int, default=7200)
    args = ap.parse_args()
    NODE_TIMEOUT[0] = max(60, args.node_timeout)
    return C.run_gate(GATE, lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
