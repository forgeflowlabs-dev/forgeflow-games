"""fighters_D release-candidate catalog for the LOCAL test copy (live/site only; nothing uploaded). 2026-12-17.
Base = the LIVE catalog (schema-1/old, models on the CDN); our new fighters swap their base model only. Skins are
separate recoloured model files in the live catalog: a skin entry is repointed only when it IS the base model (the
default look); the other skins keep their live files. usage: python -I tools/make_rc_catalog.py <tag> fid=build/rel.glb ...
Refuses a model that lacks a socket node, the accent material or a clip its catalog entry names."""
import copy, hashlib, json, os, shutil, struct, sys
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(P, "live", "site"); CAT = os.path.join(SITE, "catalog")
base = json.load(open(os.path.join(CAT, "schema-1", "old", "catalog.json"), encoding="utf-8"))
TAG = sys.argv[1]
RC = dict(a.split("=", 1) for a in sys.argv[2:])
ART = {"vashil": {"height": 2.24, "scale": 1}, "tunlan": {"height": 2.1, "scale": 1}}   # tunlan head bone 1.53 m = old 1.526   # head bone 1.64 m = the old model's 1.642 m: same size, same bar
def gl(path):
    b = open(path, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), b


def L(x):
    return x if isinstance(x, list) else list(x.values())


c = copy.deepcopy(base); bad = []; out = {}
for fid, rel in RC.items():
    src = os.path.join(P, rel); j, b = gl(src)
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
    old_model = f["art"]["model"]
    f["art"]["model"] = ref
    f["art"].update(ART.get(fid, {}))
    for s in L(c["skins"]):
        if s["fighter"] == fid and s.get("model") == old_model:
            s["model"] = ref
    out[fid] = {"src": rel, "catalog_model": ref, "bytes": len(b), "art": {k: f["art"][k] for k in ("height", "scale", "runRefSpeed")}}
if bad:
    print("REFUSED", bad); sys.exit(1)
body = json.dumps(c, separators=(",", ":")).encode("utf-8")
os.makedirs(os.path.join(CAT, "schema-1", TAG), exist_ok=True)
open(os.path.join(CAT, "schema-1", TAG, "catalog.json"), "wb").write(body)
json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": "schema-1/%s/catalog.json" % TAG,
           "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, "manifest_%s.json" % TAG), "w"), indent=1)
print(json.dumps(out, indent=1))
