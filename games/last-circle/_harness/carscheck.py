#!/usr/bin/env python
"""carscheck - are the cars really gone?  (owner ruling 2026-12-01: "remove toy cars ... if not [better models], no cars should be in the game")
NODE ONLY: no browser, no server, no file in the working copy edited.

    python _harness/carscheck.py --disk                    # the working copy: 3 maps x seeds 1, 7 (~3 min on an idle box)
    python _harness/carscheck.py --disk --plant cars-on    # negative control: a scratch copy of runtime/ with WORLD_CARS = true -> MUST FAIL

Both car sets sit behind ONE switch, maps.js `export const WORLD_CARS` (false = shipped): the roadside wrecks (assets/props/car.glb: parking lots, compound
yards, Savanna's motor pool, the wild scatter, the rotation-cover wrecks) and the Kenney Car Kit parked in the town streets (assets/props/cars/*.glb +
palette_car.png). cars_node.mjs builds every (map, seed) twice with the UNMODIFIED maps.js: once from the working copy (switch off) and once from a scratch
copy of runtime/ whose switch is flipped on (the world as it was, with its cars: the reference). Rows (3 maps x the seeds, every build):

  switch-off       the working copy's WORLD_CARS export is false
  cars-drawn       0 car instances: props.car + the rotation-cover cars + "cars/*" entries in the town kit list (the reference build has them: the count is printed)
  car-downloads    0 requests for car.glb, assets/props/cars/* or palette_car (every GLB the build loads, every root-relative fetch)
  car-colliders    0 colliders tagged "car", 0 of the exact boxes citykit gives a removed kit car; and against the reference build the collider lists differ
                   ONLY by the car colliders (every one gone) and the cover walls (one box each, nothing else added or lost): no invisible wall where a car
                   was, no other cover lost. The bots' nav grid is baked from this collider list (bots.js startNav -> NavGrid.bakeTown(W.map.colliders)).
  cover-replaced   every rotation-cover car of the reference build (the wrecks the cover pass put in the open between POIs, gameplay cover, alive after
                   grounding) has a ruined wall with a collider within 0.5 m of its spot standing >= 1.3 m over the ground there: the wall count equals
                   the old cover-car count
  loot-same        the loot / chest points are identical to the reference build's (the cars' anchors stay in the placement tests), and none within 2.6 m
                   of a removed car stands more than 0.8 m over the ground outside a house; and of the items loot.js populate() spawns (settled against the
                   static colliders) none within 2.6 m of a removed car rests more than 0.7 m over the ground / box top under it (nothing floating where a car was)
  population       every (map, seed) built on both sides

--plant cars-on   judges the reference build (switch on) as if it were the candidate: switch-off, cars-drawn, car-downloads and car-colliders must FAIL.
In plant mode only those rows count: exit 1 = the fault was detected, exit 0 = the gate is blind to it.
Exit 0 pass / 1 fail / 2 could-not-judge (node missing, a build crashed, a row measured nothing).
"""
from __future__ import annotations

import _winapi
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

GATE = "carscheck"
NODE_PROBE = os.path.join(C.HERE, "cars_node.mjs")
SWITCH_RE = re.compile(r"^export const WORLD_CARS = (true|false);", re.M)
PLANT_ROWS = {"cars-on": {"switch-off", "cars-drawn", "car-downloads", "car-colliders"}}
NODE_TIMEOUT = [900]
ITEM_GAP_MAX = 0.7          # a floor item rests 0.5 m and a chest 0.6 m over its support (loot.js); more than 0.7 m over the ground / box top under it = floating


def run_node(root, maps, seeds):
    out = os.path.join(tempfile.gettempdir(), "lc_cars_node_%d_%d.json" % (os.getpid(), abs(hash(root)) % 100000))
    vendor = os.path.join(C.ROOT, "assets", "vendor", "three")
    cmd = ["node", NODE_PROBE, "--root", root, "--vendor", vendor, "--maps", maps, "--seeds", seeds, "--out", out]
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


def scratch_on_root():
    """A scratch game root: a COPY of runtime/ with WORLD_CARS = true, and assets/ as a directory junction to the working copy's (read only, never written)."""
    dst = tempfile.mkdtemp(prefix="lc_cars_on_")
    shutil.copytree(os.path.join(C.ROOT, "runtime"), os.path.join(dst, "runtime"))
    _winapi.CreateJunction(os.path.join(C.ROOT, "assets"), os.path.join(dst, "assets"))
    mp = os.path.join(dst, "runtime", "3d", "royale", "maps.js")
    with open(mp, "rb") as fh:
        src = fh.read().decode("utf-8")
    m = SWITCH_RE.findall(src)
    if len(m) != 1:
        raise C.EnvFailure("WORLD_CARS export found %d times in maps.js (expected exactly once)" % len(m))
    src = SWITCH_RE.sub("export const WORLD_CARS = true;", src)
    with open(mp, "wb") as fh:
        fh.write(src.encode("utf-8"))
    return dst


def drop_scratch(d):
    j = os.path.join(d, "assets")
    if os.path.lexists(j):
        os.rmdir(j)                 # removes the junction itself, never what it points at
    shutil.rmtree(d, ignore_errors=True)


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
    on_root = scratch_on_root()
    try:
        ref = run_node(on_root, maps, seeds)
        cand = ref if plant == "cars-on" else run_node(C.ROOT, maps, seeds)
    finally:
        drop_scratch(on_root)
    R = {(b["map"], b["seed"]): b for b in ref["builds"]}
    N = {(b["map"], b["seed"]): b for b in cand["builds"]}
    want = [(m, int(s)) for m in maps.split(",") if m for s in seeds.split(",") if s]
    keys = [k for k in want if k in R and k in N]
    v.data["builds"] = [{"map": k[0], "seed": k[1], "ref": {"drawn": R[k]["drawn"], "colliders": R[k]["colliders"]["total"], "coverCars": len(R[k]["coverCarsOn"])},
                         "cand": {"drawn": N[k]["drawn"], "colliders": N[k]["colliders"]["total"], "cars": {x: y for x, y in (N[k]["cars"] or {}).items() if x != "walls"}}} for k in keys]
    if len(keys) != len(want):
        v.cnj("population", "built %d of %d (map, seed) pairs on both sides: missing %s" % (len(keys), len(want), [k for k in want if k not in keys]))
        return
    v.check("population", True, "%d (map, seed) builds on each side: %s" % (len(keys), ", ".join("%s s%d" % k for k in keys)), "every build")
    lab = lambda k: "%s s%d" % k  # noqa: E731

    # switch-off
    bad = [lab(k) for k in keys if N[k]["switch"] is not False]
    chk("switch-off", not bad, ("WORLD_CARS is false in every build" if not bad else "WORLD_CARS is not false in: " + ", ".join(bad)), "false")

    # cars-drawn
    ref_tot = {k: sum(R[k]["drawn"].values()) for k in keys}
    if not any(ref_tot.values()):
        chk("cars-drawn", None, "the reference build (switch on) placed no car at all: the probe cannot see cars, so 0 proves nothing")
    else:
        rows = ["%s: %d (wreck %d, cover %d, kit %d; with the switch on %d)" % (lab(k), sum(N[k]["drawn"].values()), N[k]["drawn"]["wreck"], N[k]["drawn"]["cover"], N[k]["drawn"]["kit"], ref_tot[k]) for k in keys]
        chk("cars-drawn", all(sum(N[k]["drawn"].values()) == 0 for k in keys), "car instances: " + "; ".join(rows), "0 on every map")

    # car-downloads
    ref_dl = sum(len(R[k]["loads"]["glb"]) + len(R[k]["loads"]["fetch"]) for k in keys)
    dl = {k: N[k]["loads"]["glb"] + N[k]["loads"]["fetch"] for k in keys}
    if not ref_dl:
        chk("car-downloads", None, "the reference build requested no car file: the probe cannot see car downloads")
    else:
        chk("car-downloads", all(not dl[k] for k in keys), "car file requests: " + "; ".join("%s: %d%s" % (lab(k), len(dl[k]), (" " + ", ".join(sorted(set(os.path.basename(u.split("?")[0]) for u in dl[k])))[:160]) if dl[k] else "") for k in keys)
            + " (switch on: %d over all builds)" % ref_dl, "0")

    # car-colliders
    rows, okc = [], True
    for k in keys:
        n, r = N[k], R[k]
        cn, cr = Counter(dict((s, c) for s, c in n["colliders"]["sigs"])), Counter(dict((s, c) for s, c in r["colliders"]["sigs"]))
        car_ref = Counter(s for s in r["colliders"]["kitCarSigs"])
        for s, c in cr.items():
            if s.endswith(",car"):
                car_ref[s] = c
        lost, added = cr - cn, cn - cr
        lost_noncar = sum(c for s, c in lost.items() if s not in car_ref)
        car_left = sum(min(c, cn.get(s, 0)) for s, c in car_ref.items())
        walls = (n["cars"] or {}).get("walls", []) if n["cars"] else []
        added_n = sum(added.values())
        unmatched_added = 0
        for s, c in added.items():
            f = s.split(",")
            cx, cz = (float(f[1]) + float(f[2])) / 2, (float(f[5]) + float(f[6])) / 2
            if not any(abs(cx - w["x"]) < 0.3 and abs(cz - w["z"]) < 0.3 for w in walls):
                unmatched_added += c
        ok = n["colliders"]["carTagged"] == 0 and n["colliders"]["kitCarBoxesLeft"] == 0 and car_left == 0 and lost_noncar == 0 and unmatched_added == 0 and sum(car_ref.values()) > 0
        okc = okc and ok
        rows.append("%s: car-tagged %d, kit-car boxes left %d of %d, car colliders still present %d of %d (switch on), other colliders lost %d, colliders added %d (%d not a cover wall)" % (
            lab(k), n["colliders"]["carTagged"], n["colliders"]["kitCarBoxesLeft"], n["colliders"]["kitCarBoxes"], car_left, sum(car_ref.values()), lost_noncar, added_n, unmatched_added))
    chk("car-colliders", okc, "; ".join(rows), "0 car colliders; only the cars lost and only the cover walls added")

    if plant:
        return

    # cover-replaced
    rows, okw = [], True
    total_old = 0
    for k in keys:
        old = R[k]["coverCarsOn"]
        total_old += len(old)
        walls = N[k]["cars"]["walls"] if N[k]["cars"] else []
        good = [w for w in walls if w["collider"] and w["top"] >= 1.3]
        miss = [p for p in old if not any(abs(p[0] - w["x"]) < 0.5 and abs(p[1] - w["z"]) < 0.5 for w in good)]
        ok = len(good) == len(old) == len(walls) and not miss
        okw = okw and ok
        rows.append("%s: %d cover cars with the switch on -> %d walls (%d with a collider standing >= 1.3 m), %d spots without one%s" % (
            lab(k), len(old), len(walls), len(good), len(miss), (" " + str(miss[:3])) if miss else ""))
    if total_old == 0:
        chk("cover-replaced", None, "no rotation-cover car in any reference build: nothing to judge (" + "; ".join(rows) + ")")
    else:
        chk("cover-replaced", okw, "; ".join(rows), "one wall per old cover car, same spot")

    # loot-same
    rows, okl = [], True
    for k in keys:
        same = N[k]["lootSigs"] == R[k]["lootSigs"]
        fl = [p for p in N[k]["lootNear"] if p["up"] > 0.8 and not p["house"]]
        itf = [p for p in N[k]["itemsNear"] if p["gap"] > ITEM_GAP_MAX]
        ierr = N[k].get("itemsError")
        okl = okl and same and not fl and not itf and not ierr and (N[k].get("itemsN") or 0) > 0
        rows.append("%s: %d loot points %s the switch-on build's, %d within 2.6 m of a removed car, %d floating%s; populate(): %d items, %d within 2.6 m of a removed car, %d resting more than %.2f m over their support%s%s" % (
            lab(k), len(N[k]["lootSigs"]), "identical to" if same else "DIFFERENT from", len(N[k]["lootNear"]), len(fl), (" " + json.dumps(fl[:2])) if fl else "",
            N[k].get("itemsN") or 0, len(N[k]["itemsNear"]), len(itf), ITEM_GAP_MAX, (" " + json.dumps(itf[:2])) if itf else "", (" ERROR " + ierr) if ierr else ""))
    chk("loot-same", okl, "; ".join(rows), "identical, 0 floating")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None, help="negative control: %s" % ", ".join(sorted(PLANT_ROWS)))
    ap.add_argument("--maps", default=",".join(C.MAPS))
    ap.add_argument("--seeds", default="1,7")
    ap.add_argument("--node-timeout", type=int, default=900, help="seconds each cars_node.mjs run may take (a timeout is could-not-judge)")
    args = ap.parse_args()
    NODE_TIMEOUT[0] = max(60, args.node_timeout)
    return C.run_gate(GATE, lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
