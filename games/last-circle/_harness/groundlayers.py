#!/usr/bin/env python
"""groundlayers - is the town ground drawn where the player walks, and do the cars and loot rings sit on it?  (r6 ground, 2026-12-14: "brown ground with
cars on it, feet go under it": the compound yards, sidewalks, lots, parcels, crop fields and road ribbons were drawn 0.06-0.6 m over the walk height)
NODE ONLY: no browser, no server, no file in the working copy edited.

    python _harness/groundlayers.py --disk                              # the working copy: 3 maps x seeds 1, 7, 1234, 42, 31337 on desktop MEDIUM
    python _harness/groundlayers.py --disk --plant slab-lift            # every city:ground vertex +0.08 m                         -> overlay-walk MUST FAIL
    python _harness/groundlayers.py --disk --plant slab-lift-collider   # city:ground vertices 0.5-2 m beside a low collider +0.08 -> overlay-walk MUST FAIL
    python _harness/groundlayers.py --disk --plant car-sink             # car 0 lowered 0.10 m                                     -> cars-on-ground MUST FAIL
    python _harness/groundlayers.py --disk --plant car-float            # car 1 raised 0.03 m (tyres hang)                         -> cars-on-ground MUST FAIL

groundlayers_node.mjs builds every (map, seed) with the UNMODIFIED maps.js and measures (see its header for the sampling: 7 barycentric + the lattice-exact
extremal points of every town-ground / road triangle, steep ones included, no height window; the support rule over every live collider):

  overlay-walk       (a) samples whose walk height is the TERRAIN, per map, seed and LAYER (a city:ground vertex colour; the roads mesh is one layer):
                     diff = the drawn top - the walk height. PASS when p99(diff) <= 0.03 m, max(diff) <= 0.06 m, the share with diff < -0.05 m <= 0.5 %,
                     BURIED (the terrain over the drawn surface) = 0 and FAR-OFF (drawn more than 0.6 m off heightAt) = 0 samples
  overlay-on-collider (b) INFORMATION (lead ruling L2): samples whose walk height is a collider TOP (the player stands on that object - a log bench, a box -
                     not on the overlay): counts, the share more than 5 cm under the walk, and the worst spots with their collider, per build
  same-mesh          EXACT pairwise test: 0 pairs of triangles of one mesh that overlap (> 1 cm2) closer than 1 cm (they z-fight: one polygon offset per mesh)
  cars-on-ground     every kept car, its points computed by the probe (not the generator's): every TYRE contact sinks 0..0.04 m into the drawn ground (no
                     tyre hangs), every point of the body rect on a 5 x 5 grid is between 0.02 m above and 0.04 m into it. (info: a 9 x 9 grid)
  cars-ground-drops  the cars the generator did not place because the drawn ground under them cannot meet that band ("ground") <= 6 % of the map's cars
                     (kept + those) per build (lead ruling L3)
  loot-rings         every loot / chest point over a town-ground / road surface: its ground ring (loot.js surfaceUnder: floor + 0.065 m, on a box + 0.035 m) is
                     ABOVE that surface (a ring under the paving is invisible)
  population         every (map, seed) built; every layer measured something
  (info) tris        triangles of city:ground + roads per build

In plant mode only the planted row counts: exit 1 = the fault was detected, exit 0 = the gate is blind to it.
Exit 0 pass / 1 fail / 2 could-not-judge (node missing, a build crashed, a row measured nothing, a plant not applied).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

GATE = "groundlayers"
NODE_PROBE = os.path.join(C.HERE, "groundlayers_node.mjs")
PLANT_ROWS = {"slab-lift": {"overlay-walk"}, "slab-lift-collider": {"overlay-walk"}, "car-sink": {"cars-on-ground"}, "car-float": {"cars-on-ground"}}
NODE_TIMEOUT = [3600]
P99_MAX, MAX_MAX, BELOW_SHARE = 0.03, 0.06, 0.005
TYRE_LO, TYRE_HI, BODY_LO, BODY_HI = 0.0, 0.04, -0.02, 0.04
GROUND_DROP_MAX = 0.06


def run_node(root, maps, seeds, plant):
    out = os.path.join(tempfile.gettempdir(), "lc_groundlayers_node_%d.json" % os.getpid())
    vendor = os.path.join(C.ROOT, "assets", "vendor", "three")
    cmd = ["node", NODE_PROBE, "--root", root, "--vendor", vendor, "--maps", maps, "--seeds", seeds, "--out", out]
    if plant:
        cmd += ["--plant", plant]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=NODE_TIMEOUT[0], cwd=C.ROOT)
    except FileNotFoundError:
        raise C.EnvFailure("node is not on PATH")
    except subprocess.TimeoutExpired:
        raise C.EnvFailure("groundlayers_node.mjs still running after %d s" % NODE_TIMEOUT[0])
    if p.returncode != 0 or not os.path.exists(out):
        raise C.EnvFailure("groundlayers_node.mjs exit %s: %s" % (p.returncode, " | ".join((p.stderr or p.stdout or "").strip().splitlines()[-4:])[:600]))
    with open(out, encoding="utf-8") as fh:
        doc = json.load(fh)
    os.remove(out)
    for ln in (p.stderr or "").splitlines():
        if ln.startswith("groundlayers_node "):
            print("  " + ln, flush=True)
    return doc


def main_fn(v, args):
    plant = args.plant
    if plant and plant not in PLANT_ROWS:
        raise C.HarnessError("unknown --plant %r (known: %s)" % (plant, ", ".join(sorted(PLANT_ROWS))))
    plant_rows = PLANT_ROWS[plant] if plant else None

    def chk(name, ok, detail, expect=None):
        if plant_rows is not None and name not in plant_rows:
            v.info(name + " (not counted in plant mode)", detail)
            return ok
        return v.check(name, ok, detail, expect)

    maps, seeds = args.maps, args.seeds
    print("%s: working copy%s, maps %s, seeds %s" % (GATE, (" PLANT " + plant) if plant else "", maps, seeds), flush=True)
    doc = run_node(C.ROOT, maps, seeds, plant)
    B = {(b["map"], b["seed"]): b for b in doc["builds"]}
    want = [(m, int(s)) for m in maps.split(",") if m for s in seeds.split(",") if s]
    keys = [k for k in want if k in B]
    lab = lambda k: "%s s%d" % k  # noqa: E731
    v.data["builds"] = doc["builds"]
    if len(keys) != len(want):
        v.cnj("population", "built %d of %d (map, seed) pairs: missing %s" % (len(keys), len(want), [k for k in want if k not in keys]))
        return
    empty = [lab(k) for k in keys if not B[k]["layers"] or not any(L["n"] for L in B[k]["layers"].values())]
    if empty:
        v.cnj("population", "no town-ground / road sample measured in %s" % empty)
        return
    v.check("population", True, "%d (map, seed) builds: %s" % (len(keys), ", ".join("%s (gv %s, %d sample points)" % (lab(k), B[k]["genVersion"], B[k]["samplePts"]) for k in keys)),
            "every build")
    if plant:
        for k in keys:
            print("  planted %s: %s" % (lab(k), B[k].get("planted")), flush=True)
        if not all(B[k].get("planted") for k in keys):
            v.cnj(next(iter(plant_rows)), "the plant %r was not applied in every build: %s" % (plant, [lab(k) for k in keys if not B[k].get("planted")]))
            return

    # (info) triangles
    v.info("tris", "; ".join("%s: city:ground %d + roads %d = %d (steep %d, down-facing %d)" % (
        lab(k), B[k]["tris"]["city:ground"], B[k]["tris"]["roads"], B[k]["tris"]["city:ground"] + B[k]["tris"]["roads"], B[k]["steep"], B[k]["downFacing"]) for k in keys))

    # overlay-walk (a): terrain-supported samples
    rows, bad = [], []
    for k in keys:
        for name, L in sorted(B[k]["layers"].items()):
            if not L["n"] and not L["buried"] and not L["farOff"]:
                continue
            ok = (L["n"] > 0 and L["p99"] is not None and L["p99"] <= P99_MAX and L["max"] <= MAX_MAX and L["shareBelow5cm"] <= BELOW_SHARE
                  and L["buried"] == 0 and L["farOff"] == 0)
            line = "%s %s: n %d, p99 %s, max %s, min %s, below -5 cm %.2f %%, buried %d%s, far-off %d%s" % (
                lab(k), name, L["n"], L["p99"], L["max"], L["min"], 100 * (L["shareBelow5cm"] or 0), L["buried"], (" " + json.dumps(L["buriedEx"][:2])) if L["buried"] else "",
                L["farOff"], (" " + json.dumps(L["farEx"][:2])) if L["farOff"] else "")
            if not ok:
                bad.append(line + (" worst " + json.dumps(L["worst"][:2]) if L["max"] is not None and L["max"] > MAX_MAX else "")
                           + (" low " + json.dumps(L["belowEx"][:2]) if L["shareBelow5cm"] > BELOW_SHARE else ""))
            rows.append(line)
    v.data["overlayWalkRows"] = rows
    chk("overlay-walk", not bad, ("%d layer rows FAIL: " % len(bad) + "; ".join(bad[:12])) if bad else ("%d layer rows pass (%s)" % (len(rows), "; ".join(rows[:6]) + " ...")),
        "(a) terrain-supported samples, per layer: p99 <= %.2f, max <= %.2f, below -5 cm <= %.1f %%, buried 0, far-off 0" % (P99_MAX, MAX_MAX, BELOW_SHARE * 100))

    # overlay-on-collider (b): information, never dropped
    rows = []
    for k in keys:
        Oc = B[k]["onCollider"]
        rows.append("%s: %d samples on a collider top, %d (%.2f %%) more than 5 cm under the walk, diff %s..%s (median %s); by collider %s; worst %s" % (
            lab(k), Oc["n"], Oc["below5"], 100.0 * Oc["below5"] / Oc["n"] if Oc["n"] else 0, Oc["min"], Oc["max"], Oc["median"], json.dumps(Oc["byCollider"]),
            json.dumps(Oc["worst"][:3])))
    v.data["onColliderRows"] = rows
    v.info("overlay-on-collider", "; ".join(rows))

    # same-mesh (exact pairs)
    rows, bad = [], []
    for k in keys:
        Sm = B[k]["same"]
        rows.append("%s: %d pairs (%s m2)%s" % (lab(k), Sm["pairs"], Sm["area"], (" " + json.dumps(Sm["byLab"]) + " e.g. " + json.dumps(Sm["ex"][:3])) if Sm["pairs"] else ""))
        if Sm["pairs"]:
            bad.append(rows[-1])
    chk("same-mesh", not bad, ("FAIL " + "; ".join(bad)) if bad else "; ".join(rows), "0 overlapping triangle pairs of one mesh closer than 1 cm (exact)")

    # cars-on-ground
    rows, bad, n, notab = [], [], 0, []
    for k in keys:
        cs = B[k]["cars"]
        nt = [c for c in cs if c.get("noTable")]
        if nt:
            notab.append("%s: %d cars without a footprint table" % (lab(k), len(nt)))
        cs = [c for c in cs if not c.get("noTable")]
        n += len(cs)
        out = [c for c in cs if c["tyreMin"] < TYRE_LO or c["tyreMax"] > TYRE_HI or c["bodyMin"] < BODY_LO or c["bodyMax"] > BODY_HI]
        d9 = [c for c in cs if c["dense9Min"] < BODY_LO or c["dense9Max"] > BODY_HI]
        mn = lambda f: min((c[f] for c in cs), default=None)  # noqa: E731
        mx = lambda f: max((c[f] for c in cs), default=None)  # noqa: E731
        sets = {}
        for c in cs:
            s = sets.setdefault(c["set"], [0, 0])
            s[0] += 1
            s[1] += 1 if c in out else 0
        rows.append("%s: %d cars, tyres %s..%s, body %s..%s m, %d outside (by set: %s)%s; info 9x9 body %s..%s (%d outside)" % (
            lab(k), len(cs), mn("tyreMin"), mx("tyreMax"), mn("bodyMin"), mx("bodyMax"), len(out), ", ".join("%s %d/%d" % (s, x[1], x[0]) for s, x in sorted(sets.items())),
            (" worst " + json.dumps([{x: c[x] for x in ("i", "set", "x", "z", "tyreMin", "tyreMax", "bodyMin", "bodyMax")} for c in out[:3]])) if out else "",
            mn("dense9Min"), mx("dense9Max"), len(d9)))
        if out:
            bad.append(lab(k))
    if notab or not n:
        chk("cars-on-ground", None, "could not judge every car: %s" % ("; ".join(notab) or "no car in any build"))
    else:
        chk("cars-on-ground", not bad, "; ".join(rows), "every tyre contact sinks [%.2f, %.2f] m, every 5 x 5 body point [%.2f, %.2f] m into the drawn ground" % (TYRE_LO, TYRE_HI, BODY_LO, BODY_HI))

    # cars-ground-drops
    rows, bad = [], []
    for k in keys:
        dr = B[k].get("carsDropped")
        if dr is None:
            rows.append("%s: no drop record" % lab(k))
            bad.append(None)
            continue
        kept = len([c for c in B[k]["cars"] if not c.get("noTable")])
        g = dr.get("ground", 0)
        share = g / float(kept + g) if kept + g else 0.0
        rows.append("%s: %d of %d (%.1f %%) not placed for the ground; all drops %s" % (lab(k), g, kept + g, 100 * share, json.dumps(dr)))
        if share > GROUND_DROP_MAX:
            bad.append(lab(k))
    if None in bad:
        chk("cars-ground-drops", None, "; ".join(rows))
    else:
        chk("cars-ground-drops", not bad, "; ".join(rows), "<= %.0f %% of a build's cars dropped for the ground" % (100 * GROUND_DROP_MAX))

    # loot-rings
    rows, bad, n = [], [], 0
    for k in keys:
        L = B[k]["loot"]
        n += L["n"]
        rows.append("%s: %d rings over a ground layer, %d at or under it%s, least clearance %s m" % (lab(k), L["n"], L["under"], (" " + json.dumps(L["ex"][:2])) if L["under"] else "", L["minClear"]))
        if L["under"]:
            bad.append(lab(k))
    if not n:
        chk("loot-rings", None, "no loot point over a town-ground / road surface in any build")
    else:
        chk("loot-rings", not bad, "; ".join(rows), "every ring above the drawn ground under it")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None, help="negative control: %s" % ", ".join(sorted(PLANT_ROWS)))
    ap.add_argument("--maps", default="ashgrid,isla_viva,deepwood")
    ap.add_argument("--seeds", default="1,7,1234,42,31337")
    ap.add_argument("--node-timeout", type=int, default=3600, help="seconds the groundlayers_node.mjs run may take (a timeout is could-not-judge)")
    args = ap.parse_args()
    NODE_TIMEOUT[0] = max(60, args.node_timeout)
    return C.run_gate(GATE, lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
