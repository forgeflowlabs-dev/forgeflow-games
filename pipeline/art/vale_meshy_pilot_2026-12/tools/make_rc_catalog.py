"""Release-candidate catalog for the LOCAL test copy (live/site only; nothing uploaded). 2026-12-17.
?cat=rc : Dunsom route A (A3 grip), Ardit v5a, Lisvel v5a, all at 2048 base colour; everyone else as in the pilot catalog.
Refuses a model that lacks a socket node or the accent material its catalog entry names."""
import copy, hashlib, json, os, shutil, struct, sys
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(P, "live", "site"); CAT = os.path.join(SITE, "catalog")
base = json.load(open(os.path.join(CAT, "schema-1", "pilot", "catalog.json"), encoding="utf-8"))
TAG = sys.argv[1] if len(sys.argv) > 1 else "rc"   # rcc = the same with the chunky Ardit (owner to choose)
ARDIT = {"rcc": "_ardit_v5a_chunky/ardit_2k_chunky.glb", "rc30": "_ardit_v5a_chunky30/ardit_2k_chunky30.glb",   # rc30 = 30 % chunky
         "rc4": "_ardit_v5b_chunky30/ardit_2k_chunky30.glb", "rc4k": "_ardit_v5b_chunky30/ardit_2k_chunky30.glb"}   # rc4 = 30 % chunky with the pavise back (round 4)
RC = {"dunsom": "_dunsom_v4a/dunsom_2k.glb", "ardit": ARDIT.get(TAG, "_ardit_v5a/ardit_2k.glb"),
      "lisvel": "_lisvel_v5a/lisvel_4k.glb" if TAG == "rc4k" else "_lisvel_v5a/lisvel_2k.glb"}   # rc4k: Lisvel 4K (2K vs 4K check)


def gl(path):
    b = open(path, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), b


def L(x):
    return x if isinstance(x, list) else list(x.values())


c = copy.deepcopy(base); bad = []; out = {}
for fid, rel in RC.items():
    src = os.path.join(P, "build", rel); j, b = gl(src)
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
    f["art"]["model"] = ref
    for s in L(c["skins"]):
        if s["fighter"] == fid:
            s["model"] = ref
    out[fid] = {"src": "build/" + rel, "catalog_model": ref, "bytes": len(b)}
if bad:
    print("REFUSED", bad); sys.exit(1)
body = json.dumps(c, separators=(",", ":")).encode("utf-8")
os.makedirs(os.path.join(CAT, "schema-1", TAG), exist_ok=True)
open(os.path.join(CAT, "schema-1", TAG, "catalog.json"), "wb").write(body)
json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": "schema-1/%s/catalog.json" % TAG,
           "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, "manifest_%s.json" % TAG), "w"), indent=1)
print(json.dumps(out, indent=1))
