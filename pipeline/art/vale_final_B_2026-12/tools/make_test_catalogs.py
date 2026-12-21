"""vale_final_B local test catalogs (site/ copy only; nothing uploaded). 2026-12-20.
Base = the shipped catalog (site/catalog/schema-1/old). Tags:
  fb0  : sukri / ilsheta / marund wear the NEW release-candidate base GLB with the suggested art {height, scale}
  fb1  : as fb0 but Marund scale 1.2 (size comparison)
  fsk1 : fb0 + every skin of each fighter wears its FIRST alt skin recolour GLB (stillwater / stillwater / gorgewalk)
  fsk2 : fb0 + ... SECOND alt skin (shadeprint / first_bell / long_evening)
art.model stays the new base model, so skins take the SKINNED path (mesh + skeleton, clips from art.model by bone name),
as a player who equips the skin sees it. Refuses a base model lacking a socket node, clip or accent material.
usage: python -I make_test_catalogs.py"""
import copy, hashlib, json, os, struct, sys
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAT = os.path.join(P, "site", "catalog")
RC = os.path.join(os.path.dirname(P), "vale_meshy_fighters_B", "build")
base = json.load(open(os.path.join(CAT, "schema-1", "old", "catalog.json"), encoding="utf-8"))
ART = {"sukri": (1.78, 1.10), "ilsheta": (1.90, 1.09), "marund": (2.25, 1.0)}
ALT = {"fsk1": {"sukri": "sukri_stillwater", "ilsheta": "ilsheta_stillwater", "marund": "marund_gorgewalk"},
       "fsk2": {"sukri": "sukri_shadeprint", "ilsheta": "ilsheta_first_bell", "marund": "marund_long_evening"}}
L = lambda x: x if isinstance(x, list) else list(x.values())


def gl(path):
    b = open(path, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), b


def put(b, name):
    ref = "assets/%s-%s.glb" % (hashlib.sha256(b).hexdigest()[:12], name)
    if not os.path.exists(os.path.join(CAT, ref)):
        open(os.path.join(CAT, ref), "wb").write(b)
    return ref


def write(tag, c):
    body = json.dumps(c, separators=(",", ":")).encode("utf-8")
    os.makedirs(os.path.join(CAT, "schema-1", tag), exist_ok=True)
    open(os.path.join(CAT, "schema-1", tag, "catalog.json"), "wb").write(body)
    json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": "schema-1/%s/catalog.json" % tag,
               "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, "manifest_%s.json" % tag), "w"), indent=1)


def fb(art):
    c = copy.deepcopy(base); bad = []; rep = {}
    for fid, (h, s) in art.items():
        j, b = gl(os.path.join(RC, fid, fid + "_2k.glb"))
        nodes = {n.get("name") for n in j.get("nodes", [])}; mats = {m.get("name") for m in j.get("materials", [])}
        f = next(x for x in L(c["fighters"]) if x["id"] == fid)
        miss = [v for v in f["art"]["sockets"].values() if v not in nodes]
        if f["art"].get("accentMaterial") and f["art"]["accentMaterial"] not in mats:
            miss.append("material " + f["art"]["accentMaterial"])
        clips = {a.get("name") for a in j.get("animations", [])}
        miss += ["clip " + v for v in f["art"]["clips"].values() if v not in clips]
        if miss:
            bad.append((fid, miss)); continue
        ref = put(b, fid)
        f["art"].update(model=ref, height=h, scale=s)
        for sk in L(c["skins"]):
            if sk["fighter"] == fid:
                sk["model"] = ref
        rep[fid] = {"ref": ref, "height": h, "scale": s}
    if bad:
        print("REFUSED", bad); sys.exit(1)
    return c, rep


c0, rep = fb(ART); write("fb0", c0); print("fb0", json.dumps(rep))
c1, rep = fb(dict(ART, marund=(2.25, 1.2))); write("fb1", c1); print("fb1", json.dumps(rep["marund"]))
for tag, m in ALT.items():
    c = copy.deepcopy(c0); rep = {}
    for fid, sid in m.items():
        b = open(os.path.join(P, sid + ".glb"), "rb").read(); ref = put(b, sid)
        for sk in L(c["skins"]):
            if sk["fighter"] == fid:
                sk["model"] = ref
        rep[fid] = {"skin": sid, "ref": ref}
    write(tag, c); print(tag, json.dumps(rep))
