#!/usr/bin/env python
"""carscheck - are the cars back, solid, out of the way and within budget?  (r5/cars, owner 2026-12-07: "yes credit line is fine, bring the cars back")
NODE ONLY: no browser, no server, no file in the working copy edited.

    python _harness/carscheck.py --disk                        # the working copy: 3 maps x seeds 1, 7 + one LOW build (~2 min on an idle box)
    python _harness/carscheck.py --disk --plant no-collider    # negative control: car 0's colliders killed -> car-colliders + nav MUST FAIL
    python _harness/carscheck.py --disk --plant doorway        # negative control: car 0 moved onto a house door -> keep-out MUST FAIL

The cars are the CC-BY 4.0 sets in assets/props/cars_cc/ (cars.glb for MEDIUM and up, cars_low.glb for LOW: the far models), drawn by cars.js as one
BatchedMesh, behind maps.js `export const WORLD_CARS` (true = shipped). cars_node.mjs builds every (map, seed) with the UNMODIFIED maps.js and measures
every KEPT car (map.cars.items). Rows:

  switch-on       WORLD_CARS is true in every build
  counts          per build: >= 30 cars kept, >= 75 % of the candidate spots kept (the rest dropped for overlap / door / gate / portal / house / solid, printed),
                  >= 6 different models and >= 1 wreck, every model a known id, and the theme rule (Isla Viva: no police / taxi / post van / utility truck;
                  Deepwood: no police / taxi / post van)
  car-downloads   a MEDIUM+ build asks for assets/props/cars_cc/cars.glb and nothing else car-like; the LOW build for cars_low.glb only; never the old toys
                  (car.glb, assets/props/cars/*, palette_car)
  budget          what a client downloads for the cars: cars.glb + the meshopt decoder <= 6 MB (MEDIUM+ target; hard stop 10 MB), cars_low.glb + decoder <= 1.5 MB
  car-colliders   every kept car has >= 1 live collider (prop "car", idx = the car), every vertex of its drawn near model (yaw, ground tilt, y) lies within
                  0.10 m of one of them (solid to players, bullets and bots: the sim's segment test and the nav bake read the same list), and the boxes reach
                  <= 0.65 m past the drawn footprint (axis-aligned cells of a yawed car: no wide invisible wall)
  keep-out        no car box within 1.0 m of a door (map.doors + every house door), 0.5 m past a fence gate's opening, 0.5 m of a stair / ramp collider in
                  its height band, 3.5 m of a ground portal, 0.5 m of a loot / chest point in its band; none overlapping a fence / yard collider (r5Solid);
                  no two cars' boxes overlapping. Each measured against > 0 doors and > 0 loot points (else could-not-judge)
  nav             the bots' planner (NavGrid.bakeTown over the live collider list, the grid bots.js bakes) goes AROUND a car: for up to 12 cars per build
                  (car 0 always) a path from 2.5 m in front of the car to 2.5 m behind it exists and never enters the car's boxes, where the straight line
                  between the two points crosses them; >= 5 cars judged per build
  population      every (map, seed) built

--plant no-collider   car 0's colliders are killed after the build: car-colliders and nav must FAIL.
--plant doorway       car 0 (item and boxes) is moved onto the first house door: keep-out must FAIL.
In plant mode only the planted rows count: exit 1 = the fault was detected, exit 0 = the gate is blind to it.
Exit 0 pass / 1 fail / 2 could-not-judge (node missing, a build crashed, a row measured nothing).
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

GATE = "carscheck"
NODE_PROBE = os.path.join(C.HERE, "cars_node.mjs")
PLANT_ROWS = {"no-collider": {"car-colliders", "nav"}, "doorway": {"keep-out"}}
NODE_TIMEOUT = [900]
CAR_IDS = {"sedan", "wagon", "hatchback", "compact", "minivan", "offroad", "pickup", "suv", "police", "taxi", "postvan", "utility", "wreck1", "wreck2"}
THEME_NO = {"isla_viva": {"police", "taxi", "postvan", "utility"}, "deepwood": {"police", "taxi", "postvan"}}
TOY_RE = ("/car.glb", "assets/props/cars/", "palette_car")
MIN_KEPT, MIN_KEPT_FRAC, MIN_MODELS = 30, 0.75, 6
COVER_TOL, OVERHANG_MAX = 0.10, 0.65
BUDGET_MED, BUDGET_HARD, BUDGET_LOW = 6_000_000, 10_000_000, 1_500_000
NAV_MIN = 5
LOW_BUILD = "ashgrid:7"


def run_node(root, maps, seeds, plant):
    out = os.path.join(tempfile.gettempdir(), "lc_cars_node_%d.json" % os.getpid())
    vendor = os.path.join(C.ROOT, "assets", "vendor", "three")
    cmd = ["node", NODE_PROBE, "--root", root, "--vendor", vendor, "--maps", maps, "--seeds", seeds, "--out", out]
    if plant:
        cmd += ["--plant", plant]
    else:
        cmd += ["--low-build", LOW_BUILD]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=NODE_TIMEOUT[0], cwd=C.ROOT)
    except FileNotFoundError:
        raise C.EnvFailure("node is not on PATH")
    except subprocess.TimeoutExpired:
        raise C.EnvFailure("cars_node.mjs still running after %d s" % NODE_TIMEOUT[0])
    if p.returncode != 0 or not os.path.exists(out):
        raise C.EnvFailure("cars_node.mjs exit %s: %s" % (p.returncode, " | ".join((p.stderr or p.stdout or "").strip().splitlines()[-4:])[:600]))
    with open(out, encoding="utf-8") as fh:
        doc = json.load(fh)
    os.remove(out)
    for ln in (p.stderr or "").splitlines():
        if ln.startswith("cars_node "):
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
    B = {(b["map"], b["seed"]): b for b in doc["builds"] if b["tier"] != "low"}
    LOWB = [b for b in doc["builds"] if b["tier"] == "low"]
    want = [(m, int(s)) for m in maps.split(",") if m for s in seeds.split(",") if s]
    keys = [k for k in want if k in B]
    lab = lambda k: "%s s%d" % k  # noqa: E731
    v.data["files"] = doc["files"]
    v.data["builds"] = [{"map": b["map"], "seed": b["seed"], "tier": b["tier"], "counts": b["counts"], "planted": b.get("planted"),
                         "cover": {x: y for x, y in (b.get("cover") or {}).items() if x != "carsWithoutCollider"},
                         "keepout": b.get("keepout"), "nav": b.get("nav")} for b in doc["builds"]]
    if len(keys) != len(want):
        v.cnj("population", "built %d of %d (map, seed) pairs: missing %s" % (len(keys), len(want), [k for k in want if k not in keys]))
        return
    v.check("population", True, "%d (map, seed) builds%s: %s" % (len(keys), " + 1 LOW build" if LOWB else "", ", ".join(lab(k) for k in keys)), "every build")
    if plant:
        for k in keys:
            print("  planted %s: %s" % (lab(k), B[k].get("planted")), flush=True)
        if not all(B[k].get("planted") for k in keys):
            v.cnj(next(iter(plant_rows)), "the plant %r was not applied in every build: %s" % (plant, [lab(k) for k in keys if not B[k].get("planted")]))
            return

    # switch-on
    bad = [lab(k) for k in keys if B[k]["switch"] is not True]
    chk("switch-on", not bad, "WORLD_CARS is true in every build" if not bad else "WORLD_CARS is not true in: " + ", ".join(bad), "true")

    # counts
    rows, okc = [], True
    for k in keys:
        c = B[k]["counts"]
        models = c["byModel"]
        unknown = sorted(set(models) - CAR_IDS)
        themed = sorted(set(models) & THEME_NO.get(k[0], set()))
        wrecks = models.get("wreck1", 0) + models.get("wreck2", 0)
        frac = c["kept"] / c["candidates"] if c["candidates"] else 0
        ok = c["kept"] >= MIN_KEPT and frac >= MIN_KEPT_FRAC and len(models) >= MIN_MODELS and wrecks >= 1 and not unknown and not themed and c["drawn"]
        okc = okc and ok
        rows.append("%s: %d kept of %d spots (%.0f %%; dropped %s), %d models, %d wrecks, sets %s%s%s%s" % (
            lab(k), c["kept"], c["candidates"], frac * 100, json.dumps(c["dropped"]), len(models), wrecks, json.dumps(c["bySet"]),
            (" UNKNOWN " + str(unknown)) if unknown else "", (" OFF-THEME " + str(themed)) if themed else "", "" if c["drawn"] else " NOT DRAWN (no BatchedMesh)"))
    chk("counts", okc, "; ".join(rows), ">= %d kept, >= %d %% of spots, >= %d models, >= 1 wreck, themed" % (MIN_KEPT, MIN_KEPT_FRAC * 100, MIN_MODELS))

    # car-downloads
    rows, okd = [], True
    for b in [B[k] for k in keys] + LOWB:
        got = b["loads"]["glb"] + b["loads"]["fetch"]
        want_f = "assets/props/cars_cc/cars_low.glb" if b["tier"] == "low" else "assets/props/cars_cc/cars.glb"
        toys = [u for u in got if any(t in "/" + u for t in TOY_RE)]
        names = sorted(set(u.split("?")[0] for u in got))
        ok = names == [want_f] and not toys
        okd = okd and ok
        rows.append("%s s%d (%s): %s" % (b["map"], b["seed"], b["tier"], ", ".join(names) or "nothing"))
    if not LOWB and not plant:
        chk("car-downloads", None, "no LOW build was made: the LOW file cannot be judged (" + "; ".join(rows) + ")")
    else:
        chk("car-downloads", okd, "; ".join(rows), "cars.glb (MEDIUM+) / cars_low.glb (LOW) only, no toy files")

    # budget
    F = doc["files"]
    med, low, dec = F.get("assets/props/cars_cc/cars.glb"), F.get("assets/props/cars_cc/cars_low.glb"), F.get("assets/vendor/three/examples/jsm/libs/meshopt_decoder.module.js")
    if med is None or low is None or dec is None:
        chk("budget", None, "a car file is missing on disk: %s" % json.dumps(F))
    else:
        chk("budget", med + dec <= BUDGET_MED and low + dec <= BUDGET_LOW,
            "MEDIUM+ download cars.glb %d + decoder %d = %d bytes (target %d, hard stop %d); LOW cars_low.glb %d + decoder = %d bytes (bar %d)" % (
                med, dec, med + dec, BUDGET_MED, BUDGET_HARD, low, low + dec, BUDGET_LOW), "<= 6 MB / <= 1.5 MB")

    # car-colliders
    rows, okk, nomodel = [], True, 0
    for k in keys:
        cv = B[k]["cover"]
        nomodel += cv.get("noModel", 0) + (0 if cv.get("measured") else 1)
        wc = cv["carsWithoutCollider"]
        wxz = cv["worstXZ"]
        ok = not wc and wxz is not None and wxz <= COVER_TOL and cv.get("overhangMax") is not None and cv["overhangMax"] <= OVERHANG_MAX and cv["measured"] == B[k]["counts"]["kept"]
        okk = okk and ok
        rows.append("%s: %d cars measured, %d without a collider%s, worst vertex %s m outside its boxes (%d of %d verts > %.2f m), boxes reach %s m past the drawn body at worst (p50 %s)%s" % (
            lab(k), cv["measured"], len(wc), (" " + json.dumps(wc[:2])) if wc else "", "INF (no box)" if wxz is None else wxz, cv["vertsOut"], cv["verts"], COVER_TOL,
            cv.get("overhangMax"), cv.get("overhangP50"), (" worst " + json.dumps(cv.get("overhangWorst"))) if cv.get("overhangMax") and cv["overhangMax"] > OVERHANG_MAX else ""))
    if nomodel:
        chk("car-colliders", None, "the drawn car geometry was not decoded in %d build(s): cover cannot be judged (%s)" % (nomodel, "; ".join(rows)))
    else:
        chk("car-colliders", okk, "; ".join(rows), "every car boxed, every vertex within %.2f m, reach <= %.2f m" % (COVER_TOL, OVERHANG_MAX))

    # keep-out
    rows, oko, blind = [], True, []
    for k in keys:
        ko = B[k]["keepout"]
        if not ko["doors"] or not ko["loot"]:
            blind.append(lab(k))
        ok = ko["violN"] == 0
        oko = oko and ok
        rows.append("%s: %d violations%s (closest: door %s m, gate %s m past the opening, stair/ramp %s m, portal %s m, loot %s m; %d fence hits, %d car overlaps; vs %d doors, %d gates, %d ramps, %d fence/yard boxes, %d loot points)" % (
            lab(k), ko["violN"], (" " + json.dumps(ko["viol"][:3])) if ko["violN"] else "", ko["minDoor"], ko["minGate"], ko["minRamp"], ko["minPortal"], ko["minLoot"],
            ko["fenceHits"], ko["carOverlap"], ko["doors"], ko["gates"], ko["ramps"], ko["solid"], ko["loot"]))
    if blind:
        chk("keep-out", None, "no doors or no loot points to measure against in %s: %s" % (blind, "; ".join(rows)))
    else:
        chk("keep-out", oko, "; ".join(rows), "0 violations")

    # nav
    rows, okn, few = [], True, []
    for k in keys:
        n = B[k]["nav"]
        if n.get("note"):
            chk("nav", None, "%s: %s" % (lab(k), n["note"]))
            return
        if n["tried"] < NAV_MIN:
            few.append(lab(k))
        ok = n["tried"] >= NAV_MIN and n["around"] == n["tried"] and not n["through"] and not n["noPath"] and n["straightOpen"] == 0
        okn = okn and ok
        rows.append("%s: %d cars judged, %d paths around, %d through a car%s, %d no path%s, %d where the straight line missed the car" % (
            lab(k), n["tried"], n["around"], len(n["through"]), (" " + json.dumps(n["through"][:2])) if n["through"] else "", len(n["noPath"]),
            (" " + json.dumps(n["noPath"][:2])) if n["noPath"] else "", n["straightOpen"]))
    if few and not plant:
        chk("nav", None, "fewer than %d cars could be judged in %s: %s" % (NAV_MIN, few, "; ".join(rows)))
    else:
        chk("nav", okn, "; ".join(rows), "every judged car walked around")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None, help="negative control: %s" % ", ".join(sorted(PLANT_ROWS)))
    ap.add_argument("--maps", default=",".join(C.MAPS))
    ap.add_argument("--seeds", default="1,7")
    ap.add_argument("--node-timeout", type=int, default=900, help="seconds the cars_node.mjs run may take (a timeout is could-not-judge)")
    args = ap.parse_args()
    NODE_TIMEOUT[0] = max(60, args.node_timeout)
    return C.run_gate(GATE, lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
