"""LOCAL test catalogs for the in-game check (live/site only; nothing uploaded). 2026-12-20.
old : the live catalog 2026.12.2, every asset ref absolute to the live CDN (read only).
fdb : old + the three new base models (release candidates) with the suggested art {height, scale}; skin entries that
      ARE the base model are repointed to it (as make_rc_catalog.py in fighters_D).
fd1 / fd2 : fdb, and EVERY skin entry of each fighter (base included) wears its first / second alt recolour GLB, so the
      game takes the skinned path (skin = mesh + skeleton, clips from art.model by bone name) whichever look is equipped.
Refuses a model missing a socket, the accent material or a clip the catalog names. usage: python -I make_test_catalogs.py"""
import copy, hashlib, json, os, re, shutil, struct
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(P, "live", "site"); CAT = os.path.join(SITE, "catalog")
CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/catalog/"
RC = {"vashil": "../vale_meshy_fighters_D/build/_vashil_v5a/vashil_2k.glb", "tunlan": "../vale_meshy_fighters_D/build/_tunlan_v5c/tunlan_2k.glb",
      "rishal": "../vale_meshy_fighters_D/build/rishal/rishal_2k.glb"}
ART = json.load(open(os.path.join(P, "build", "suggested_art.json")))
ALT = {"fd1": {"vashil": "vashil_chalkline", "tunlan": "tunlan_noon_fair", "rishal": "rishal_chalkline"},
       "fd2": {"vashil": "vashil_first_bell", "tunlan": "tunlan_lamplit", "rishal": "rishal_lamplit"}}
L = lambda x: x if isinstance(x, list) else list(x.values())
pat = re.compile(r"^assets/[0-9a-f]{12}-")
def walk(x):
    if isinstance(x, dict): return {k: walk(v) for k, v in x.items()}
    if isinstance(x, list): return [walk(v) for v in x]
    return CDN + x if isinstance(x, str) and pat.match(x) else x
def gl(path):
    b = open(path, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), b
def local(path, name):
    b = open(path, "rb").read(); ref = "assets/%s-%s.glb" % (hashlib.sha256(b).hexdigest()[:12], name)
    if not os.path.exists(os.path.join(CAT, ref)): shutil.copyfile(path, os.path.join(CAT, ref))
    return ref
def write(tag, c):
    body = json.dumps(c, separators=(",", ":")).encode("utf-8")
    os.makedirs(os.path.join(CAT, "schema-1", tag), exist_ok=True)
    open(os.path.join(CAT, "schema-1", tag, "catalog.json"), "wb").write(body)
    json.dump({"format": 1, "product": "vale", "schemas": {"1": {"version": c["version"], "catalog": f"schema-1/{tag}/catalog.json",
               "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}, open(os.path.join(CAT, f"manifest_{tag}.json"), "w"), indent=1)
old = walk(json.load(open(os.path.join(P, "live", "catalog_2026.12.2.json"), encoding="utf-8")))
write("old", old)
fdb = copy.deepcopy(old); rep = {}
for fid, rel in RC.items():
    src = os.path.normpath(os.path.join(P, rel)); j, _ = gl(src)
    f = next(x for x in L(fdb["fighters"]) if x["id"] == fid)
    nodes = {n.get("name") for n in j["nodes"]}; mats = {m.get("name") for m in j["materials"]}; clips = {a.get("name") for a in j.get("animations", [])}
    miss = [s for s in f["art"]["sockets"].values() if s not in nodes] + (["accent"] if f["art"].get("accentMaterial", "accent") not in mats else []) + \
           ["clip " + v for v in f["art"]["clips"].values() if v not in clips]
    if miss: raise SystemExit(f"REFUSED {fid} {miss}")
    ref = local(src, fid); old_model = f["art"]["model"]; f["art"]["model"] = ref; f["art"].update(ART[fid])
    for s in L(fdb["skins"]):
        if s["fighter"] == fid and s.get("model") == old_model: s["model"] = ref
    rep[fid] = {"model": ref, "art": ART[fid]}
write("fdb", fdb)
for tag, m in ALT.items():
    c = copy.deepcopy(fdb)
    for fid, sid in m.items():
        j, _ = gl(os.path.join(P, sid + ".glb"))
        f = next(x for x in L(c["fighters"]) if x["id"] == fid)
        miss = [s for s in f["art"]["sockets"].values() if s not in {n.get("name") for n in j["nodes"]}]
        if miss: raise SystemExit(f"REFUSED skin {sid} {miss}")
        ref = local(os.path.join(P, sid + ".glb"), sid)
        for s in L(c["skins"]):
            if s["fighter"] == fid: s["model"] = ref
        rep[tag + "/" + fid] = ref
    write(tag, c)
open(os.path.join(SITE, "config.js"), "w").write("// LOCAL TEST ONLY (vale_final_D): offline, local catalogs. ?cat=old|fdb|fd1|fd2\n"
    "(function(){var m=/[?&]cat=([a-z0-9]+)/.exec(location.search);var t=m?m[1]:'fdb';"
    "window.VALE_CONFIG = { catalog: './catalog/manifest_'+t+'.json', server: null };})();\n")
print(json.dumps(rep, indent=1))
