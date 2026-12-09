#!/usr/bin/env python
"""furnlook - does the indoor furniture read as real materials, or as flat pastel toys?  (owner 2026-12-08: the furniture is "C-": pastel plastic;
r5/furniture audit, option A built by the r5 build lane). NODE ONLY: no browser, no server, no file in the working copy edited.

    python _harness/furnlook.py --disk                         # 3 maps, seed 7: desktop medium (judged), low + phone (byte-identical), medium cost (~15-25 min)
    python _harness/furnlook.py --disk --plant old-pastel      # the shipped C- palette re-applied to the measured batches -> MUST FAIL on every map
    python _harness/furnlook.py --disk --plant low-palette     # a scratch runtime whose furniture palette hook runs on LOW / phones too -> MUST FAIL

furnlook_node.mjs builds each map with the UNMODIFIED maps.js and reads the BAKED furniture batch ("houses:pieces@all": every authored piece + every Kenney kit
GLB, the colours exactly as the game uploads them: the per-vertex albedo the shader starts from, 8-bit linear, and the surface code tki), area-weighted.
Rows (per map, desktop medium = the BLDV look; the bars are the audit's, accepted by the lead as written):
  pastel        share with sRGB V >= 0.80 and 0.12 <= S <= 0.60 (light, tinted: peach wood, salmon / baby-blue upholstery, mint plants)        <= 8 %
  ceiling       share with a channel at the 8-bit ceiling (>= 254: the indoor lift clipped it)                                                <= 3 %
  loud          share with S >= 0.60 and V >= 0.60 (candy colours)                                                                             <= 4 %
  bright        area-weighted mean linear luminance of the albedo                                                                              0.08 .. 0.30
  flat          share whose code's photo detail varies < 5 % (the std of the shader's luminance multiplier clamp(1 + (d * 1.9922 - 1) * gain,
                0.3, 1.9) over the code's layer of assets/tex/bld_detail.jpg; layer and gain read from maps.js BLD_CODES)                        <= 30 %
  low-identical LOW and a phone (medium + touch): both house batches (pieces, inside) byte-identical to the base commit's: a sha256 over every used buffer
                (position, normal, uv, colour, code, index, ranges) + the material's look state (fixtures/furnlook_ref.json, base b11685157)
  no-new-cost   desktop medium: the same number of meshes / BatchedMeshes as the base commit (draw calls), the same program keys, and the same furniture and
                inside triangle counts (no contact plate was added). r5/cars: the car set's one BatchedMesh ("props:cars") is counted apart and printed (its
                cost is judged by carscheck's budget and perf_district), every other object counts as before
Exit 0 pass / 1 fail / 2 could-not-judge. In plant mode exit 1 = the fault was detected, exit 0 = the gate is blind to it.
"""
from __future__ import annotations

import _winapi
import argparse
import colorsys
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

GATE = "furnlook"
NODE_PROBE = os.path.join(C.HERE, "furnlook_node.mjs")
REF_FIX = os.path.join(C.HERE, "fixtures", "furnlook_ref.json")
BARS = {"pastel": 8.0, "ceiling": 3.0, "loud": 4.0, "flat": 30.0, "bright_lo": 0.08, "bright_hi": 0.30}
LOOK_ROWS = ("pastel", "ceiling", "loud", "bright", "flat")
# the planted fault: Kenney Furniture Kit 2.0's raw factors (linear, as three's GLTFLoader reads baseColorFactor) - the shipped C- palette
KENNEY = {"wood": (0.896, 0.604, 0.392), "carpet": (0.947, 0.366, 0.341), "carpetBlue": (0.356, 0.514, 0.871), "metal": (0.737, 0.823, 0.838)}
K_INDOOR = {"isla_viva": 0.8 * 1.32, "ashgrid": 0.8 * 1.8, "deepwood": 0.95 * 1.22}
PLANT_RUNTIME = {"low-palette": ("if (BLDV) {                                       // (r5/furniture, desktop medium+ only) the muted furniture palette",
                                 "if (true) {                                       // (r5/furniture, desktop medium+ only) the muted furniture palette")}
PLANT_ROWS = {"old-pastel": {"pastel", "ceiling", "loud", "bright", "flat"}, "low-palette": {"low-identical"}}
NODE_TIMEOUT = [3600]


def run_node(root, maps, seed, tier, touch=False):
    out = os.path.join(tempfile.gettempdir(), "lc_furnlook_%d_%d_%s%s.json" % (os.getpid(), abs(hash(root)) % 100000, tier, "t" if touch else ""))
    vendor = os.path.join(C.ROOT, "assets", "vendor", "three")
    cmd = ["node", NODE_PROBE, "--root", root, "--vendor", vendor, "--maps", maps, "--seed", str(seed), "--tier", tier, "--out", out] + (["--touch"] if touch else [])
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=NODE_TIMEOUT[0], cwd=C.ROOT)
    except FileNotFoundError:
        raise C.EnvFailure("node is not on PATH")
    except subprocess.TimeoutExpired:
        raise C.EnvFailure("furnlook_node.mjs still running after %d s" % NODE_TIMEOUT[0])
    if p.returncode != 0 or not os.path.exists(out):
        raise C.EnvFailure("furnlook_node.mjs exit %s: %s" % (p.returncode, " | ".join((p.stderr or p.stdout or "").strip().splitlines()[-4:])[:600]))
    with open(out, encoding="utf-8") as fh:
        doc = json.load(fh)
    os.remove(out)
    for ln in (p.stdout or "").splitlines():
        if ln.startswith("furnlook_node "):
            print("  " + ln, flush=True)
    return doc


def scratch_root(plant):
    old, new = PLANT_RUNTIME[plant]
    dst = tempfile.mkdtemp(prefix="lc_furnlook_%s_" % plant)
    shutil.copytree(os.path.join(C.ROOT, "runtime"), os.path.join(dst, "runtime"))
    _winapi.CreateJunction(os.path.join(C.ROOT, "assets"), os.path.join(dst, "assets"))
    mp = os.path.join(dst, "runtime", "3d", "royale", "maps.js")
    with open(mp, "rb") as fh:
        src = fh.read().decode("utf-8")
    if src.count(old) != 1:
        drop_scratch(dst)
        raise C.EnvFailure("plant %s: its target text is in maps.js %d times (expected exactly once)" % (plant, src.count(old)))
    with open(mp, "wb") as fh:
        fh.write(src.replace(old, new).encode("utf-8"))
    return dst


def drop_scratch(d):
    j = os.path.join(d, "assets")
    if os.path.lexists(j):
        os.rmdir(j)
    shutil.rmtree(d, ignore_errors=True)


def bld_codes():
    """maps.js BLD_CODES -> [(layer, gain)] in code order (the game's own table, read from the working copy)"""
    with open(os.path.join(C.ROOT, "runtime", "3d", "royale", "maps.js"), encoding="utf-8") as fh:
        src = fh.read()
    i = src.find("const BLD_CODES = [")
    j = src.find("\n];", i)
    if i < 0 or j < 0:
        return None
    body = "\n".join(ln.split("//")[0] for ln in src[i + len("const BLD_CODES = ["):j].splitlines())
    rows = re.findall(r"\[([^\[\]]+)\]", body)
    out = []
    for r in rows:
        v = [float(x) for x in r.split(",")]
        if len(v) != 8:
            return None
        out.append((int(v[0]), v[3]))
    return out


def code_std(codes):
    from PIL import Image
    im = np.asarray(Image.open(os.path.join(C.ROOT, "assets", "tex", "bld_detail.jpg")).convert("RGB"), dtype=np.float64)
    n = im.shape[0] // 512
    out = {}
    for code, (layer, gain) in enumerate(codes):
        if layer >= n:
            out[code] = None
            continue
        r = im[layer * 512:(layer + 1) * 512, :, 0] / 255.0
        out[code] = float(np.clip(1 + (r * 1.9922 - 1) * gain, 0.3, 1.9).std()) if gain > 0 else 0.0
    return out


def lin2srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def rows_of(b):
    cols, areas, codes = [], [], []
    for k, a in b["colours"].items():
        c, code = k.split("|")
        cols.append([int(t) / 255.0 for t in c.split(",")]); areas.append(a); codes.append(int(float(code)))
    return np.array(cols), np.array(areas), np.array(codes)


def plant_old_pastel(cols, codes, k_indoor):
    """the C- look: every wood-coded face back to Kenney's peach, every fabric face to salmon / baby blue, every smooth face to the pale-cyan metal x the lift"""
    out = cols.copy()
    for i in range(len(cols)):
        c = codes[i]
        src = KENNEY["wood"] if c == 11 else KENNEY["carpet"] if (c in (10, 18) and i % 3) else KENNEY["carpetBlue"] if c in (10, 18) else KENNEY["metal"] if c in (15, 19) else None
        if src is not None:
            out[i] = np.minimum(1.0, np.array(src) * k_indoor)
    return out


def judge(cols, areas, codes, cstd):
    A = areas.sum()
    s = lin2srgb(cols)
    hsv = np.array([colorsys.rgb_to_hsv(*c) for c in s])
    S, V = hsv[:, 1], hsv[:, 2]
    sh = lambda m: float(areas[m].sum() / A * 100)  # noqa: E731
    lum = cols @ np.array([0.2126, 0.7152, 0.0722])
    flat = np.array([(cstd.get(int(c)) if cstd.get(int(c)) is not None else 0.0) < 0.05 for c in codes])
    return {"pastel": sh((V >= 0.80) & (S >= 0.12) & (S <= 0.60)), "ceiling": sh(cols.max(axis=1) >= 254 / 255.0),
            "loud": sh((S >= 0.60) & (V >= 0.60)), "bright": float((lum * areas).sum() / A), "flat": sh(flat), "area": float(A)}


def main_fn(v, args):
    plant = args.plant
    if plant and plant not in PLANT_ROWS:
        raise C.HarnessError("unknown --plant %r (known: %s)" % (plant, ", ".join(sorted(PLANT_ROWS))))

    def chk(name, ok, detail, expect=None):
        if plant and name not in PLANT_ROWS[plant]:
            v.info(name + " (not counted in plant mode)", detail)
            return ok
        return v.check(name, ok, detail, expect)

    maps, seed = args.maps, args.seed
    mlist = [m for m in maps.split(",") if m]
    print("%s: working copy%s, maps %s, seed %d" % (GATE, (" PLANT " + plant) if plant else "", maps, seed), flush=True)
    codes = bld_codes()
    if not codes:
        v.cnj("population", "maps.js BLD_CODES could not be read")
        return
    cstd = code_std(codes)
    ref = None
    if os.path.exists(REF_FIX):
        with open(REF_FIX, encoding="utf-8") as fh:
            ref = json.load(fh)
    root = scratch_root(plant) if plant in PLANT_RUNTIME else C.ROOT
    try:
        med = run_node(root, maps, seed, "medium") if plant != "low-palette" else None
        low = run_node(root, maps, seed, "low") if plant in (None, "low-palette") else None
        tch = run_node(root, maps, seed, "medium", touch=True) if plant in (None, "low-palette") else None
    finally:
        if root != C.ROOT:
            drop_scratch(root)
    v.data.update({"codeStd": cstd, "medium": med and {m: {k: x for k, x in r.items() if k != "batches"} for m, r in med["maps"].items()}})

    if med:
        miss = [m for m in mlist if m not in med["maps"] or "houses:pieces@all" not in med["maps"][m]["batches"]]
        if miss:
            v.cnj("population", "no furniture batch on desktop medium for: %s" % miss)
            return
        v.check("population", True, "%d maps built on desktop medium, seed %d" % (len(mlist), seed), "every map")
        res = {r: [] for r in LOOK_ROWS}
        oks = {r: True for r in LOOK_ROWS}
        for m in mlist:
            b = med["maps"][m]["batches"]["houses:pieces@all"]
            cols, areas, cds = rows_of(b)
            if plant == "old-pastel":
                cols = plant_old_pastel(cols, cds, K_INDOOR.get(m, 1.0))
            J = judge(cols, areas, cds, cstd)
            v.data.setdefault("look", {})[m] = J
            ok = {"pastel": J["pastel"] <= BARS["pastel"], "ceiling": J["ceiling"] <= BARS["ceiling"], "loud": J["loud"] <= BARS["loud"],
                  "bright": BARS["bright_lo"] <= J["bright"] <= BARS["bright_hi"], "flat": J["flat"] <= BARS["flat"]}
            for r in LOOK_ROWS:
                oks[r] = oks[r] and ok[r]
                res[r].append("%s %s%s" % (m, ("%.3f" % J[r]) if r == "bright" else ("%.1f %%" % J[r]), "" if ok[r] else " FAIL"))
        expect = {"pastel": "<= 8 %", "ceiling": "<= 3 %", "loud": "<= 4 %", "bright": "0.08 .. 0.30", "flat": "<= 30 %"}
        for r in LOOK_ROWS:
            chk(r, oks[r], "; ".join(res[r]), expect[r])
        if plant == "old-pastel":
            per = {m: [r for r in LOOK_ROWS if not ({"pastel": v.data["look"][m]["pastel"] <= BARS["pastel"], "ceiling": v.data["look"][m]["ceiling"] <= BARS["ceiling"],
                   "loud": v.data["look"][m]["loud"] <= BARS["loud"], "bright": BARS["bright_lo"] <= v.data["look"][m]["bright"] <= BARS["bright_hi"],
                   "flat": v.data["look"][m]["flat"] <= BARS["flat"]}[r])] for m in mlist}
            v.info("plant per map", "; ".join("%s fails %s" % (m, per[m] or "NOTHING (blind on this map)") for m in mlist))
            if any(not per[m] for m in mlist):
                v.check("plant-every-map", False, "the plant passed on: %s" % [m for m in mlist if not per[m]], "fails on every map")
    if low is not None:
        rows, okl = [], True
        if not ref:
            chk("low-identical", None, "no reference fixture %s" % REF_FIX)
        else:
            for m in mlist:
                for lab, doc, key in (("low", low, "low"), ("phone", tch, "phone")):
                    R = ref.get(key, {}).get(m)
                    N = doc["maps"].get(m)
                    if not R or not N:
                        okl = None if okl is not False else okl; rows.append("%s %s: missing" % (m, lab)); continue
                    for bn in ("houses:pieces@all", "houses:inside@all"):
                        a, b = R.get(bn), N["batches"].get(bn, {}).get("fp")
                        same = a == b
                        okl = okl and same if okl is not None else okl
                        if not same:
                            rows.append("%s %s %s: %s != base %s" % (m, lab, bn, b and b[:16], a and a[:16]))
            chk("low-identical", okl, ("every batch byte-identical to the base commit (%d maps x low + phone x 2 batches)" % len(mlist)) if okl else "; ".join(rows), "identical")
    if med and not plant:
        if not ref:
            v.cnj("no-new-cost", "no reference fixture %s" % REF_FIX)
        else:
            rows, okc = [], True
            for m in mlist:
                R, N = ref["medium"].get(m), med["maps"][m]
                if not R:
                    okc = None; rows.append("%s: no reference" % m); continue
                tr = {bn: N["batches"][bn]["tris"] for bn in N["batches"]}
                ok = N["meshes"] == R["meshes"] and N["batched"] == R["batched"] and N["programs"] == R["programs"] and tr == R["tris"]
                okc = okc and ok
                cars = N.get("cars") or {}
                rows.append("%s: meshes %d (base %d), batched %d (base %d), programs %s, tris %s (base %s)%s%s" % (
                    m, N["meshes"], R["meshes"], N["batched"], R["batched"], "same" if N["programs"] == R["programs"] else ("DIFFERENT %s vs %s" % (N["programs"], R["programs"])),
                    tr, R["tris"], (" [the car set counted apart (carscheck budget + perf_district judge it): %d mesh, programs %s]" % (cars.get("meshes", 0), cars.get("programs"))) if cars.get("meshes") else "",
                    "" if ok else " FAIL"))
            chk("no-new-cost", okc, "; ".join(rows), "same draws, programs, triangles")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None, help="negative control: %s" % ", ".join(sorted(PLANT_ROWS)))
    ap.add_argument("--maps", default="isla_viva,ashgrid,deepwood")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--node-timeout", type=int, default=3600)
    args = ap.parse_args()
    NODE_TIMEOUT[0] = max(60, args.node_timeout)
    return C.run_gate(GATE, lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
