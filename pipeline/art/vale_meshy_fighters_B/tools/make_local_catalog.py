"""Local VALE test catalog: the live catalog with every asset ref made absolute to the live CDN (read-only, CORS *),
except the pilot fighters' models, which point at local content-addressed copies. Writes live/site/catalog/.
Nothing is uploaded anywhere."""
import hashlib, json, os, re, shutil
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/catalog/"
SITE = os.path.join(P, "live", "site")
PILOT = ["ardit", "vashil", "marund", "lisvel", "dunsom"]
# Lisvel / Dunsom v3x (2026-12-16): the body was scaled so the head bone sits where the old model's does in game
# (old Lisvel 1.605 m x scale 1.07, old Dunsom 1.676 m), so the old in-game height x scale is kept, at scale 1
ART_HEIGHT = {"ardit": 2.35, "lisvel": 2.08, "dunsom": 2.05}     # Ardit v3 after the 2026-12-16 shrink: idle box 1.87 x 2.35 x 0.99 m (old live 1.62 x 2.42)
cat = json.load(open(os.path.join(P, "live", "catalog.json"), encoding="utf-8"))
pat = re.compile(r"^assets/[0-9a-f]{12}-")
def walk(x):
    if isinstance(x, dict): return {k: walk(v) for k, v in x.items()}
    if isinstance(x, list): return [walk(v) for v in x]
    if isinstance(x, str) and pat.match(x): return CDN + x
    return x
cat = walk(cat)
# OLD-vs-NEW comparison: the same catalog with the live (old) models, chosen by ?cat=old in config.js
old_body = json.dumps(cat, separators=(",", ":")).encode("utf-8")
os.makedirs(os.path.join(SITE, "catalog", "assets"), exist_ok=True)
local = {}
for f in PILOT:
    src = os.path.join(P, "build", f, f + ".glb")
    b = open(src, "rb").read()
    ref = "assets/%s-%s.glb" % (hashlib.sha256(b).hexdigest()[:12], f)
    shutil.copyfile(src, os.path.join(SITE, "catalog", ref))
    local[f] = ref
fs = cat["fighters"] if isinstance(cat["fighters"], list) else list(cat["fighters"].values())
for fd in fs:
    if fd["id"] in local:
        fd["art"]["model"] = local[fd["id"]]
        # art.height drives the bar floor (height x scale + 0.35) and the chest aim point (0.55 x height); keep it at the
        # model's MEASURED idle height (model_audit idleBox h), scale 1 (the GLB is authored in metres)
        if fd["id"] in ART_HEIGHT:
            fd["art"]["height"] = ART_HEIGHT[fd["id"]]; fd["art"]["scale"] = 1
        socks = fd["art"]["sockets"]
        if fd["id"] == "lisvel":
            socks["weapon"] = "prop.L"      # the bow is in her LEFT hand in the v3x mesh
        if fd["id"] == "marund":
            socks["weapon"] = "prop.R"; socks["weapon_tip"] = "x_maul_head"
sk = cat["skins"] if isinstance(cat["skins"], list) else list(cat["skins"].values())
for s in sk:
    if s["fighter"] in local:
        s["model"] = local[s["fighter"]]
cat["version"] = cat["version"]
body = json.dumps(cat, separators=(",", ":")).encode("utf-8")
os.makedirs(os.path.join(SITE, "catalog", "schema-1", "pilot"), exist_ok=True)
open(os.path.join(SITE, "catalog", "schema-1", "pilot", "catalog.json"), "wb").write(body)
man = {"format": 1, "product": "vale", "schemas": {"1": {"version": cat["version"], "catalog": "schema-1/pilot/catalog.json",
       "sha256": hashlib.sha256(body).hexdigest()}}, "history": []}
json.dump(man, open(os.path.join(SITE, "catalog", "manifest.json"), "w"), indent=1)
os.makedirs(os.path.join(SITE, "catalog", "schema-1", "old"), exist_ok=True)
open(os.path.join(SITE, "catalog", "schema-1", "old", "catalog.json"), "wb").write(old_body)
man_old = {"format": 1, "product": "vale", "schemas": {"1": {"version": cat["version"], "catalog": "schema-1/old/catalog.json",
           "sha256": hashlib.sha256(old_body).hexdigest()}}, "history": []}
json.dump(man_old, open(os.path.join(SITE, "catalog", "manifest_old.json"), "w"), indent=1)
open(os.path.join(SITE, "config.js"), "w").write("// LOCAL PILOT TEST ONLY: offline (no game server), local catalog. ?cat=old = the live models for comparison.\n"
    "window.VALE_CONFIG = { catalog: /[?&]cat=old/.test(location.search) ? './catalog/manifest_old.json' : './catalog/manifest.json', server: null };\n")
print(local)
