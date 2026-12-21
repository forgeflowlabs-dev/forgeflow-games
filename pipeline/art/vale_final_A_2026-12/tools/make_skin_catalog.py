"""vale_final_A copy of the pilot tool (2026-12-19). Local test catalogs (live/site only; nothing uploaded) that put the
recolour skins on screen in the real game. From ?cat=fc (fighters_A release candidates burdam/ervet/hesmi) two tags:
  ?cat=fs1 : every skin of burdam / ervet / hesmi wears its FIRST alt skin's recolour GLB (stillwater, stillwater, gorgewalk)
  ?cat=fs2 : ... its SECOND alt skin's recolour GLB (almanac, lamplit, shadeprint)
art.model stays the new base model, so the game takes the SKINNED path (skin = mesh + skeleton, clips from art.model by
bone name), exactly as a player who equips the skin would see it.
usage: python -I make_skin_catalog.py"""
import copy, hashlib, json, os
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAT = os.path.join(P, "live", "site", "catalog")
rc = json.load(open(os.path.join(CAT, "schema-1", "fc", "catalog.json"), encoding="utf-8"))
ALT = {"fs1": {"burdam": "burdam_stillwater", "ervet": "ervet_stillwater", "hesmi": "hesmi_gorgewalk"},
       "fs2": {"burdam": "burdam_almanac", "ervet": "ervet_lamplit", "hesmi": "hesmi_shadeprint"}}
L = lambda x: x if isinstance(x, list) else list(x.values())
for tag, m in ALT.items():
    c = copy.deepcopy(rc); rep = {}
    for fid, sid in m.items():
        b = open(os.path.join(P, f"{sid}.glb"), "rb").read()
        ref = f"assets/{hashlib.sha256(b).hexdigest()[:12]}-{sid}.glb"
        if not os.path.exists(os.path.join(CAT, ref)):
            open(os.path.join(CAT, ref), "wb").write(b)
        for s in L(c["skins"]):
            if s["fighter"] == fid:
                s["model"] = ref
        rep[fid] = {"skin": sid, "ref": ref, "bytes": len(b),
                    "base_model": next(f for f in L(c["fighters"]) if f["id"] == fid)["art"]["model"]}
    body = json.dumps(c, separators=(",", ":")).encode("utf-8")
    os.makedirs(os.path.join(CAT, "schema-1", tag), exist_ok=True)
    open(os.path.join(CAT, "schema-1", tag, "catalog.json"), "wb").write(body)
    json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": f"schema-1/{tag}/catalog.json",
               "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, f"manifest_{tag}.json"), "w"), indent=1)
    print(tag, json.dumps(rep))
