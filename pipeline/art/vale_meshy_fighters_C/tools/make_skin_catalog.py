"""Local test catalogs (live/site only; nothing uploaded) that put the recolour skins on screen in practice (2026-12-17).
From ?cat=rc4 (new models, Ardit 30 % chunky with the pavise back) two tags are made:
  ?cat=sk1 : every skin of ardit / dunsom / lisvel wears its FIRST alt skin's recolour GLB (chalkline, highrim, gorgewalk)
  ?cat=sk2 : ... its SECOND alt skin's recolour GLB (first_bell, almanac, almanac)
art.model stays the new base model, so the game takes the SKINNED path (skin = mesh + skeleton, clips from art.model by
bone name, CONTRACT: actors.ts fighterTemplate), exactly as a player who equips the skin would see it.
usage: python -I make_skin_catalog.py"""
import copy, hashlib, json, os, shutil
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAT = os.path.join(P, "live", "site", "catalog")
rc = json.load(open(os.path.join(CAT, "schema-1", "rc4", "catalog.json"), encoding="utf-8"))
ALT = {"sk1": {"ardit": "ardit_chalkline", "dunsom": "dunsom_highrim", "lisvel": "lisvel_gorgewalk"},
       "sk2": {"ardit": "ardit_first_bell", "dunsom": "dunsom_almanac", "lisvel": "lisvel_almanac"}}
L = lambda x: x if isinstance(x, list) else list(x.values())
for tag, m in ALT.items():
    c = copy.deepcopy(rc); rep = {}
    for fid, sid in m.items():
        b = open(os.path.join(P, "build", "_skins", f"{sid}.glb"), "rb").read()
        ref = f"assets/{hashlib.sha256(b).hexdigest()[:12]}-{sid}.glb"
        if not os.path.exists(os.path.join(CAT, ref)):
            open(os.path.join(CAT, ref), "wb").write(b)
        for s in L(c["skins"]):
            if s["fighter"] == fid:
                s["model"] = ref
        rep[fid] = {"skin": sid, "ref": ref, "bytes": len(b)}
    body = json.dumps(c, separators=(",", ":")).encode("utf-8")
    os.makedirs(os.path.join(CAT, "schema-1", tag), exist_ok=True)
    open(os.path.join(CAT, "schema-1", tag, "catalog.json"), "wb").write(body)
    json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": f"schema-1/{tag}/catalog.json",
               "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, f"manifest_{tag}.json"), "w"), indent=1)
    print(tag, json.dumps(rep))
