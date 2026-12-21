"""LOCAL test catalogs for the final_C skins (live/site in this folder only; nothing uploaded). 2026-12-20.
Base = fighters_C's pilot test catalog (live/pilot_catalog_from_C.json, the one its RCs were checked with; refs made
absolute: CDN ones stay, local "assets/..." ones point at fighters_C's served copies, read-only).
Tags (?cat=<tag> in live/site/index.html):
  old  : unchanged (live models)
  new  : kemdo/nurrow/odrum/ulkro = RC base model + suggested art {height, scale}; every skin of them = the base model
  sk1  : as new, every skin of each fighter = its FIRST alt-skin recolour GLB (skinned path: mesh+skeleton, clips from art.model)
  sk2  : ... its SECOND alt-skin recolour GLB
usage: python -I make_test_catalogs.py [scale_json] (default work/suggested_art.json)"""
import copy, hashlib, json, re, shutil, sys
from pathlib import Path
P = Path(__file__).resolve().parent.parent
SITE = P / "live/site"; CAT = SITE / "catalog"
C_URL = "http://localhost:8765/pipeline/art/vale_meshy_fighters_C/live/site/catalog/"
base = json.load(open(P / "live/pilot_catalog_from_C.json", encoding="utf-8"))
pat = re.compile(r"^assets/[0-9a-f]{12}-")
def walk(x):
    if isinstance(x, dict): return {k: walk(v) for k, v in x.items()}
    if isinstance(x, list): return [walk(v) for v in x]
    if isinstance(x, str) and pat.match(x): return C_URL + x
    return x
base = walk(base)
L = lambda x: x if isinstance(x, list) else list(x.values())
SUG = json.load(open(sys.argv[1] if len(sys.argv) > 1 else P / "work/suggested_art.json", encoding="utf-8"))
ALT = {"kemdo": ["kemdo_highrim", "kemdo_long_evening"], "nurrow": ["nurrow_noon_fair", "nurrow_shadeprint"],
       "odrum": ["odrum_noon_fair", "odrum_shadeprint"], "ulkro": ["ulkro_highrim", "ulkro_long_evening"]}
def local(src, name):
    b = open(src, "rb").read(); ref = f"assets/{hashlib.sha256(b).hexdigest()[:12]}-{name}.glb"
    if not (CAT / ref).exists(): (CAT / "assets").mkdir(parents=True, exist_ok=True); shutil.copyfile(src, CAT / ref)
    return ref
def write(tag, c):
    body = json.dumps(c, separators=(",", ":")).encode("utf-8")
    (CAT / "schema-1" / tag).mkdir(parents=True, exist_ok=True); (CAT / "schema-1" / tag / "catalog.json").write_bytes(body)
    json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": f"schema-1/{tag}/catalog.json",
               "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(CAT / f"manifest_{tag}.json", "w"), indent=1)
write("old", base)
rep = {}
for tag, which in (("new", None), ("sk1", 0), ("sk2", 1)):
    c = copy.deepcopy(base)
    for fid in ALT:
        ref = local(P.parent / "vale_meshy_fighters_C/build" / f"_{fid}_v5a/{fid}_2k.glb", fid)
        f = next(x for x in L(c["fighters"]) if x["id"] == fid)
        f["art"]["model"] = ref; f["art"]["height"] = SUG[fid]["height"]; f["art"]["scale"] = SUG[fid]["scale"]
        sref = ref if which is None else local(P / f"{ALT[fid][which]}.glb", ALT[fid][which])
        for s in L(c["skins"]):
            if s["fighter"] == fid: s["model"] = sref
        rep.setdefault(tag, {})[fid] = {"model": ref, "skin_model": sref, **SUG[fid]}
    write(tag, c)
(SITE / "config.js").write_text("// LOCAL final_C TEST ONLY: offline, local catalogs. ?cat=old|new|sk1|sk2 (default new).\n"
    "(function(){var m=/[?&]cat=([a-z0-9]+)/.exec(location.search);var t=m?m[1]:'new';"
    "window.VALE_CONFIG = { catalog: './catalog/manifest_'+t+'.json', server: null };})();\n", encoding="utf-8")
print(json.dumps(rep, indent=1))
