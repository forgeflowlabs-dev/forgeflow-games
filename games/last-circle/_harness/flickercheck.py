#!/usr/bin/env python
"""w10_flicker - do two drawn surfaces of a house lie in one plane? (owner 2026-12-21: "some textures in houses FLICKERS - like overlay is broken or something")
NODE ONLY: no browser, no server, no file in the working copy edited.

    python _harness/flickercheck.py --disk                          # the working copy: 3 maps, seed 7, desktop MEDIUM (finish / dressing) + LOW + a phone (medium + touch)
    python _harness/flickercheck.py --rev a3558b9f                  # a git revision (runtime exported to a temp dir; assets: the working copy's, read-only)
    python _harness/flickercheck.py --disk --plant pic-flush        # housegen PIC_OFF 0.004 -> 0: a print flush on its canvas again  -> house-coplanar MUST FAIL
    python _harness/flickercheck.py --disk --plant no-zf            # maps.js meshData opts.zf off: coplanar box faces left in one plane -> house-coplanar MUST FAIL
    (--builds medium,low,medium+touch is the default; a plant run may pass one build, e.g. --builds low)

flickercheck_node.mjs builds every map with the game code and tests EVERY pair of drawn house / structure triangles in world space (BatchedMesh instances by
their matrices): same facing (normal within 1e-3), planes within 2 cm, projected areas overlapping > 1 cm2, not the same colour + surface code + material.
The depth buffer cannot order two such triangles when their planes coincide: the overlap shimmers between the two surfaces as the camera moves.

  population        every map built on every build (desktop medium, low, phone), with housegen houses and triangles
  house-coplanar    EXACT pairs (plane gap < 0.1 mm) with a triangle inside a housegen house's bounds (+0.3 m): 0 on every map and build
                    (owner 2026-12-21 "Yes, fix them too": low and phones too)
  (info) house-gaps the house pairs by plane gap (0.1-1, 1-3, 3-6, 6-10, 10-20 mm: the 24-bit depth buffer with the 0.1 m near plane resolves 1 mm to ~40 m)
  (info) other      the exact pairs of the town structures outside the houses (compounds, POIs, landmark pieces), by mesh

In plant mode only the planted row counts: exit 1 = the fault was detected, exit 0 = the gate is blind to it.
Exit 0 pass / 1 fail / 2 could-not-judge (node missing, a build crashed, a plant not applied).
"""
from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

GATE = "w10_flicker"
NODE_PROBE = os.path.join(C.HERE, "flickercheck_node.mjs")
HG = os.path.join("runtime", "3d", "royale", "housegen.js")
MJ = os.path.join("runtime", "3d", "royale", "maps.js")
PLANTS = {
    "pic-flush": ({"house-coplanar"}, [(HG, "const PIC_OFF = 0.004;", "const PIC_OFF = 0;")]),
    "no-zf": ({"house-coplanar"}, [(MJ, "art: W10V && !!artTexW, zf: true };", "art: W10V && !!artTexW, zf: false };")]),
}
NODE_TIMEOUT = [3600]


def make_tree(rev, plant):
    """A temp game dir: runtime from git REV (or the working copy) + the plant's text swaps; assets = a junction to the working copy's (read-only use)."""
    tmp = tempfile.mkdtemp(prefix="lc_flicker_")
    game = os.path.join(tmp, "last-circle")
    os.makedirs(game)
    if rev:
        top = subprocess.run(["git", "-C", C.ROOT, "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()
        p = subprocess.run(["git", "-C", top, "archive", rev, "games/last-circle/runtime"], capture_output=True)
        if p.returncode != 0:
            raise C.EnvFailure("git archive %s failed: %s" % (rev, p.stderr.decode("utf-8", "replace")[:300]))
        with tarfile.open(fileobj=io.BytesIO(p.stdout)) as tf:
            for m in tf.getmembers():
                rel = m.name.split("games/last-circle/", 1)[-1]
                if not rel or ".." in rel.split("/"):
                    continue
                m.name = rel
                tf.extract(m, game)
    else:
        shutil.copytree(os.path.join(C.ROOT, "runtime"), os.path.join(game, "runtime"))
    link = os.path.join(game, "assets")
    r = subprocess.run(["cmd", "/c", "mklink", "/J", link, os.path.join(C.ROOT, "assets")], capture_output=True, text=True) if os.name == "nt" else None
    if r is None:
        os.symlink(os.path.join(C.ROOT, "assets"), link)
    elif r.returncode != 0:
        raise C.EnvFailure("mklink /J failed: %s" % (r.stdout + r.stderr)[:300])
    applied = []
    if plant:
        for rel, a, b in PLANTS[plant][1]:
            f = os.path.join(game, rel)
            s = open(f, encoding="utf-8").read()
            if s.count(a) != 1:
                applied.append(None)
                continue
            open(f, "w", encoding="utf-8").write(s.replace(a, b))
            applied.append(rel)
    return tmp, game, applied


def drop_tree(tmp):
    link = os.path.join(tmp, "last-circle", "assets")
    try:
        os.rmdir(link) if os.name == "nt" else os.unlink(link)   # (the junction only - never the working copy's assets behind it)
    except OSError:
        return                                                    # (left in the temp dir rather than risk a walk into the target)
    shutil.rmtree(tmp, ignore_errors=True)


def run_node(root, maps, seed, tier, touch=False):
    out = os.path.join(tempfile.gettempdir(), "lc_flickercheck_node_%d_%s%s.json" % (os.getpid(), tier, "t" if touch else ""))
    vendor = os.path.join(C.ROOT, "assets", "vendor", "three")
    cmd = ["node", NODE_PROBE, "--root", root, "--vendor", vendor, "--maps", maps, "--seed", str(seed), "--tier", tier, "--out", out] + (["--touch"] if touch else [])
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=NODE_TIMEOUT[0], cwd=C.ROOT)
    except FileNotFoundError:
        raise C.EnvFailure("node is not on PATH")
    except subprocess.TimeoutExpired:
        raise C.EnvFailure("flickercheck_node.mjs still running after %d s" % NODE_TIMEOUT[0])
    if p.returncode != 0 or not os.path.exists(out):
        raise C.EnvFailure("flickercheck_node.mjs exit %s: %s" % (p.returncode, " | ".join((p.stderr or p.stdout or "").strip().splitlines()[-4:])[:600]))
    with open(out, encoding="utf-8") as fh:
        doc = json.load(fh)
    os.remove(out)
    for ln in (p.stderr or "").splitlines():
        if ln.startswith("flickercheck_node "):
            print("  " + ln, flush=True)
    return doc


def main_fn(v, args):
    plant = args.plant
    if plant and plant not in PLANTS:
        raise C.HarnessError("unknown --plant %r (known: %s)" % (plant, ", ".join(sorted(PLANTS))))
    plant_rows = PLANTS[plant][0] if plant else None

    def chk(name, ok, detail, expect=None):
        if plant_rows is not None and name not in plant_rows:
            v.info(name + " (not counted in plant mode)", detail)
            return ok
        return v.check(name, ok, detail, expect)

    tmp = None
    root = C.ROOT
    try:
        if args.rev or plant:
            tmp, root, applied = make_tree(args.rev, plant)
            if plant and (not applied or None in applied):
                v.cnj(next(iter(plant_rows)), "the plant %r did not apply (anchor not found once): %s" % (plant, applied))
                return
            print("%s: %s%s -> %s" % (GATE, ("git " + args.rev) if args.rev else "working copy", (" PLANT " + plant) if plant else "", root), flush=True)
        builds = [b for b in args.builds.split(",") if b]
        docs = {}
        for b in builds:
            tier, _, t = b.partition("+")
            docs[b] = run_node(root, args.maps, args.seed, tier or args.tier, t == "touch")
    finally:
        if tmp:
            drop_tree(tmp)
    maps = [m for m in args.maps.split(",") if m]
    v.data["builds"] = {b: d["maps"] for b, d in docs.items()}
    lab = lambda b: {"medium": "desktop medium", "low": "low", "medium+touch": "phone"}.get(b, b)
    miss = ["%s %s" % (lab(b), m) for b in builds for m in maps if m not in docs[b]["maps"] or not docs[b]["maps"][m]["houses"] or not docs[b]["maps"][m]["tris"]]
    if miss:
        v.cnj("population", "maps not built or without houses / triangles: %s" % miss)
        return
    v.check("population", True, "; ".join("%s %s: %d houses, %d triangles in %d meshes (%d s)" % (lab(b), m, R["houses"], R["tris"], R["meshes"], R["ms"] // 1000)
                                          for b in builds for m in maps for R in [docs[b]["maps"][m]]),
            "every map built with houses on every build (%s; seed %d)" % (", ".join(lab(b) for b in builds), args.seed))
    rows, bad, gaps, oth = [], [], [], []
    for b in builds:
        bins = docs[b]["bins"]
        for m in maps:
            R = docs[b]["maps"][m]
            n = R["house"][0]
            rows.append("%s %s: %d%s" % (lab(b), m, n, (" by mesh %s e.g. %s" % (json.dumps(R["houseKinds"]), json.dumps(R["houseEx"][:3]))) if n else ""))
            if n:
                bad.append("%s %s" % (lab(b), m))
            gaps.append("%s %s: %s" % (lab(b), m, ", ".join("%s %d" % (k, c) for k, c in zip(bins, R["house"]))))
            oth.append("%s %s: %d exact pairs outside the houses %s" % (lab(b), m, R["other"][0], json.dumps(R["otherKinds"])))
    chk("house-coplanar", not bad, ("FAIL " if bad else "") + "; ".join(rows), "0 exact (plane gap < 0.1 mm) same-facing overlapping drawn triangle pairs in a house, every map and build")
    v.info("house-gaps", "; ".join(gaps))
    v.info("other", "; ".join(oth))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None, help="negative control: %s" % ", ".join(sorted(PLANTS)))
    ap.add_argument("--maps", default="isla_viva,ashgrid,deepwood")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--tier", default="medium")
    ap.add_argument("--builds", default="medium,low,medium+touch", help="comma list of tier[+touch] builds (default: desktop medium, low, a phone)")
    ap.add_argument("--node-timeout", type=int, default=3600)
    args = ap.parse_args()
    NODE_TIMEOUT[0] = max(60, args.node_timeout)
    return C.run_gate(GATE, lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
