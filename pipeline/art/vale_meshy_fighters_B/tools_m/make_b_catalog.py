"""fighters_B local test catalog (live/site only; nothing uploaded). 2026-12-17.
usage: python -I make_b_catalog.py <tag> <fid>=<glb rel to build/>[:height[:scale]] ...
base = the shipped catalog (schema-1/old, CDN models); each named fighter (and its skins) wears the new GLB.
Refuses a model that lacks a socket node, a clip or the accent material its catalog entry names."""
import copy, hashlib, json, os, shutil, struct, sys
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAT = os.path.join(P, "live", "site", "catalog")
base = json.load(open(os.path.join(CAT, "schema-1", "old", "catalog.json"), encoding="utf-8"))
TAG = sys.argv[1]


def gl(path):
    b = open(path, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), b


c = copy.deepcopy(base); bad = []; out = {}
for arg in sys.argv[2:]:
    fid, rest = arg.split("=", 1); parts = rest.split(":")
    src = os.path.join(P, "build", parts[0]); j, b = gl(src)
    nodes = {n.get("name") for n in j.get("nodes", [])}; mats = {m.get("name") for m in j.get("materials", [])}
    f = next(x for x in c["fighters"] if x["id"] == fid)
    miss = [s for s in f["art"]["sockets"].values() if s not in nodes]
    if f["art"].get("accentMaterial") and f["art"]["accentMaterial"] not in mats:
        miss.append("material " + f["art"]["accentMaterial"])
    clips = {a.get("name") for a in j.get("animations", [])}
    miss += ["clip " + v for v in f["art"]["clips"].values() if v not in clips]
    if miss:
        bad.append((fid, miss)); continue
    ref = "assets/%s-%s.glb" % (hashlib.sha256(b).hexdigest()[:12], fid)
    if not os.path.exists(os.path.join(CAT, ref)):
        shutil.copyfile(src, os.path.join(CAT, ref))
    f["art"]["model"] = ref
    if len(parts) > 1: f["art"]["height"] = float(parts[1])
    if len(parts) > 2: f["art"]["scale"] = float(parts[2])
    for s in c["skins"]:
        if s["fighter"] == fid:
            s["model"] = ref
    out[fid] = {"src": "build/" + parts[0], "catalog_model": ref, "bytes": len(b), "height": f["art"]["height"], "scale": f["art"]["scale"]}
if bad:
    print("REFUSED", bad); sys.exit(1)
body = json.dumps(c, separators=(",", ":")).encode("utf-8")
os.makedirs(os.path.join(CAT, "schema-1", TAG), exist_ok=True)
open(os.path.join(CAT, "schema-1", TAG, "catalog.json"), "wb").write(body)
json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": "schema-1/%s/catalog.json" % TAG,
           "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, "manifest_%s.json" % TAG), "w"), indent=1)
print(json.dumps(out, indent=1))
