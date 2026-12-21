"""Strip non-hips translation and all scale channels from a fighter GLB (no shrug from position tracks), then
gltf-transform optimize: webp <=1024 textures (2048 for the Meshy v3 fighters), meshopt, NO simplify (keeps skinning).
usage: python post.py <fighter>"""
import json, os, struct, subprocess, sys
f = sys.argv[1]
B = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "build", f)
src, mid, dst = (os.path.join(B, x) for x in (f + "_raw.glb", f + "_strip.glb", f + ".glb"))
b = open(src, "rb").read(); jl = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + jl]); rest = b[20 + jl:]
dropped = 0; stepped = 0
for a in j["animations"]:
    keep, smap, ns = [], {}, []
    for c in a["channels"]:
        name = j["nodes"][c["target"]["node"]].get("name")
        p = c["target"]["path"]
        if p == "scale" or (p == "translation" and name != "hips"):
            dropped += 1; continue
        if c["sampler"] not in smap:
            smap[c["sampler"]] = len(ns); ns.append(a["samplers"][c["sampler"]])
        c["sampler"] = smap[c["sampler"]]; keep.append(c)
    for sm in ns:      # no STEP tracks: the exporter writes constant channels as STEP; LINEAR is identical for them and
        if sm.get("interpolation") == "STEP":   # never snaps if a later edit makes one move
            sm["interpolation"] = "LINEAR"; stepped += 1
    a["channels"], a["samplers"] = keep, ns
js = json.dumps(j, separators=(",", ":")).encode(); js += b" " * ((4 - len(js) % 4) % 4)
with open(mid, "wb") as o:
    o.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + len(rest)))
    o.write(struct.pack("<II", len(js), 0x4E4F534A)); o.write(js); o.write(rest)
print("dropped channels", dropped, "STEP->LINEAR samplers", stepped)
# surface step (2026-12-16 halo / colour round, tools/surface_post.mjs): ORM (baked AO + roughness zones), repainted
# albedo when there is one, inside-out closed shells flipped. On for the Meshy v3 fighters; SURF=0 = the old output.
MESHY_V3 = f in ("ardit", "lisvel", "dunsom", "kemdo", "nurrow", "odrum", "ulkro")
if os.environ.get("SURF", "1" if MESHY_V3 else "0") == "1":
    r = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "surface_post.mjs"), mid, mid, B, f],
                       capture_output=True, text=True, encoding="utf-8")
    print((r.stdout + r.stderr).strip()[-900:])
    if r.returncode:
        raise SystemExit("surface step failed")
# base colour at 2048 for the Meshy fighters (the old fighters ship 2048; Meshy delivers 2048, 1024 cost Lisvel 22 % of
# her local texture contrast, measured luma gradient 0.0138 -> 0.0108); the ORM stays at its own 1024
TEX = os.environ.get("TEX_SIZE", "2048" if MESHY_V3 else "1024")
cmd = ["gltf-transform", "optimize", mid, dst, "--texture-size", TEX, "--texture-compress", "webp",
       "--simplify", "false", "--compress", "meshopt", "--instance", "false", "--join", "false", "--palette", "false", "--flatten", "false"]
r = subprocess.run(" ".join('"%s"' % c for c in cmd), shell=True, capture_output=True, text=True, encoding="utf-8")
print(r.returncode, (r.stdout + r.stderr)[-600:].encode("ascii", "replace").decode())
print("size", os.path.getsize(src), "->", os.path.getsize(dst))
# LOD0 at the LoL-style budget (owner research brief: ~7-10k tris if the look holds). Ratio per fighter; checked by eye
# at the game camera (shots/lod10k_check_<f>.jpg) before it is turned on. 0 = off.
LOD_RATIO = {"ardit": 0.67, "lisvel": float(os.environ.get("LOD_R", "0.67")), "dunsom": float(os.environ.get("LOD_R", "0.67")),
             **{k: float(os.environ.get("LOD_R", "0.67")) for k in ("kemdo", "nurrow", "odrum", "ulkro")}}.get(f, 0.0) if os.environ.get("LOD", "1") == "1" else 0.0
if LOD_RATIO:
    tmp = dst[:-4] + "_simp.glb"
    # fighters_C 2026-12-18 (Ulkro): LOD_LOCK=1 locks the UV-seam borders: the plain simplify opened 54 seam cracks
    # (0.66 m) on her closed raw mesh (0 open edges before it)
    _lk = ["--lock-border", "true"] if os.environ.get("LOD_LOCK") == "1" else []
    for c in (["gltf-transform", "simplify", dst, tmp, "--ratio", str(LOD_RATIO), "--error", "0.002"] + _lk,
              ["gltf-transform", "meshopt", tmp, dst]):
        r = subprocess.run(" ".join('"%s"' % x for x in c), shell=True, capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            raise SystemExit("LOD step failed: " + (r.stdout + r.stderr)[-400:].encode("ascii", "replace").decode())
    os.remove(tmp)
    print("LOD0 simplify ratio", LOD_RATIO, "size ->", os.path.getsize(dst))
