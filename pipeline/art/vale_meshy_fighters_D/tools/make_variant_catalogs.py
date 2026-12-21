"""Dunsom A/B test catalogs for the LOCAL test copy (live/site only; nothing uploaded). 2026-12-17.

Starts from the pilot catalog (schema-1/pilot/catalog.json written by make_local_catalog.py) and writes, per tag,
schema-1/<tag>/catalog.json + catalog/manifest_<tag>.json; config.js maps ?cat=<tag> to it (?cat=old unchanged).
  a2k / a4k / b2k / b4k : Dunsom = route A / B at 2048 / 4096 base colour, everyone else as in the pilot catalog
  sa2k / sa4k / sb2k / sb4k : STRESS: every fighter's art = that Dunsom build, each fighter loading its OWN copy
                              (distinct URL -> its own textures on the GPU): the worst case of a fully re-made roster
"""
import copy, hashlib, json, os, shutil
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(P, "live", "site"); CAT = os.path.join(SITE, "catalog")
base = json.load(open(os.path.join(CAT, "schema-1", "pilot", "catalog.json"), encoding="utf-8"))
SRC = {"a2k": "_dunsom_v4a/dunsom_2k.glb", "a4k": "_dunsom_v4a/dunsom_4k.glb",
       "b2k": "_dunsom_v4b/dunsom_2k.glb", "b4k": "_dunsom_v4b/dunsom_4k.glb"}


def put(src, salt=""):
    b = open(src, "rb").read()
    ref = "assets/%s-dunsom%s.glb" % (hashlib.sha256(b + salt.encode()).hexdigest()[:12], salt)
    dst = os.path.join(CAT, ref)
    if not os.path.exists(dst):
        shutil.copyfile(src, dst)
    return ref


def fighters(c):
    return c["fighters"] if isinstance(c["fighters"], list) else list(c["fighters"].values())


def write(tag, cat):
    body = json.dumps(cat, separators=(",", ":")).encode("utf-8")
    os.makedirs(os.path.join(CAT, "schema-1", tag), exist_ok=True)
    open(os.path.join(CAT, "schema-1", tag, "catalog.json"), "wb").write(body)
    man = {"format": 1, "product": "vale", "schemas": {"1": {"version": cat["version"], "catalog": "schema-1/%s/catalog.json" % tag,
           "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}
    json.dump(man, open(os.path.join(CAT, "manifest_%s.json" % tag), "w"), indent=1)


tags = []
for tag, rel in SRC.items():
    src = os.path.join(P, "build", rel)
    c = copy.deepcopy(base)
    ref = put(src)
    dun = next(f for f in fighters(c) if f["id"] == "dunsom")
    dun["art"]["model"] = ref
    for s in (c["skins"] if isinstance(c["skins"], list) else list(c["skins"].values())):
        if s["fighter"] == "dunsom":
            s["model"] = ref
    write(tag, c); tags.append(tag)
    # stress: every fighter wears this Dunsom (own copy each)
    cs = copy.deepcopy(c)
    dart = next(f for f in fighters(cs) if f["id"] == "dunsom")["art"]
    for f in fighters(cs):
        keep = {k: f["art"][k] for k in ("portrait", "splash", "icon") if k in f["art"]}
        f["art"] = {**copy.deepcopy(dart), **keep, "model": put(src, "_" + f["id"])}
    for s in (cs["skins"] if isinstance(cs["skins"], list) else list(cs["skins"].values())):
        s["model"] = next(f for f in fighters(cs) if f["id"] == s["fighter"])["art"]["model"]
    write("s" + tag, cs); tags.append("s" + tag)
open(os.path.join(SITE, "config.js"), "w").write(
    "// LOCAL PILOT TEST ONLY: offline (no game server), local catalog. ?cat=old = the live models for comparison;\n"
    "// ?cat=a2k|a4k|b2k|b4k = Dunsom route A / B at 2K / 4K; ?cat=s<tag> = every fighter wears that Dunsom (stress).\n"
    "(function(){var m=/[?&]cat=([a-z0-9]+)/.exec(location.search);var t=m?m[1]:'';\n"
    "window.VALE_CONFIG = { catalog: t==='old' ? './catalog/manifest_old.json' : (t ? './catalog/manifest_'+t+'.json' : './catalog/manifest.json'), server: null };})();\n")
print(tags)
