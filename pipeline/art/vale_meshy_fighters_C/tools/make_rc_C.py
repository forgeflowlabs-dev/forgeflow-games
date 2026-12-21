"""fighters_C release-candidate catalog for the LOCAL test copy (live/site only; nothing uploaded). 2026-12-17.
usage: python tools/make_rc_C.py <tag> kemdo [nurrow ...]   -> live/site/catalog/manifest_<tag>.json (?cat=<tag>)
Each new model is built at world size, so art.scale = 1 and art.height = old height x old scale (the pilot convention,
Lisvel 1.94 x 1.07 -> 2.08). Refuses a model that lacks a socket node, the accent material or a clip its entry names."""
import copy, hashlib, json, os, shutil, struct, sys
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAT = os.path.join(P, "live", "site", "catalog")
base = json.load(open(os.path.join(CAT, "schema-1", "pilot", "catalog.json"), encoding="utf-8"))
TAG, FIDS = sys.argv[1], sys.argv[2:]


def gl(path):
    b = open(path, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), b


L = lambda x: x if isinstance(x, list) else list(x.values())
c = copy.deepcopy(base); bad = []; out = {}
for fid in FIDS:
    src = os.path.join(P, "build", "_%s_v5a" % fid, "%s_2k.glb" % fid); j, b = gl(src)
    nodes = {n.get("name") for n in j.get("nodes", [])}; mats = {m.get("name") for m in j.get("materials", [])}
    f = next(x for x in L(c["fighters"]) if x["id"] == fid)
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
    old_h, old_s = f["art"]["height"], f["art"].get("scale", 1)
    f["art"]["model"] = ref; f["art"]["scale"] = 1; f["art"]["height"] = round(old_h * old_s, 2)
    for s in L(c["skins"]):
        if s["fighter"] == fid:
            s["model"] = ref
    out[fid] = {"src": os.path.relpath(src, P), "catalog_model": ref, "bytes": len(b), "height": f["art"]["height"]}
if bad:
    print("REFUSED", bad); sys.exit(1)
body = json.dumps(c, separators=(",", ":")).encode("utf-8")
os.makedirs(os.path.join(CAT, "schema-1", TAG), exist_ok=True)
open(os.path.join(CAT, "schema-1", TAG, "catalog.json"), "wb").write(body)
json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": "schema-1/%s/catalog.json" % TAG,
           "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, "manifest_%s.json" % TAG), "w"), indent=1)
print(json.dumps(out, indent=1))
