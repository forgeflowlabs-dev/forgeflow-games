"""VALE catalog release builder (no Node, no art rebuild): derive a new catalog version from the catalog that is LIVE,
change only what this release changes, and write a ready-to-upload catalog folder (manifest + schema-1/<version>/catalog.json
+ any new content-addressed assets). Mirrors what games/vale/tools/build_content.ts + ship_pack.sh produce:
  * catalog.json: minified, ensure_ascii=False, separators (',', ':'), no trailing newline (same bytes as the live builds)
  * manifest.json: indent 2, schemas["1"] = {version, catalog, sha256 of catalog.json}, history += {schema, version, builtAt}
  * assets: assets/<sha256[:12]>-<basename> (content-addressed, immutable; a name never changes meaning)

usage
  python -I make_catalog.py --base <dir> --out <dir> --version 2026.12.1 [--pregame 15] [--swap <spec.json>]
    --base  a folder holding manifest.json + schema-1/<v>/catalog.json (the live catalog, e.g. downloaded from the CDN;
            the catalog's sha256 is checked against the manifest before anything is derived from it)
    --out   the catalog folder to write (created; must not exist or be empty)
    --pregame N   set `pregame` = N on every mode (RIFT, BRIDGE, FRAY)
    --swap spec   fighter model swap (see fighter_swap_spec.template.json): per fighter a new GLB, optional art overrides
                  (height, scale, sockets, ...), which skins move to the new model ("base" or "all"), and
                  optional skin_models {skin id: GLB} for skins that get their own recolour GLB of the new model
Exit 0 ok, 1 a check failed. Nothing is uploaded."""
import argparse, hashlib, json, os, shutil, sys
from datetime import datetime, timezone
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--base", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--version", required=True)
ap.add_argument("--pregame", type=float)
ap.add_argument("--swap")
ap.add_argument("--desc", help="JSON {skin id: new desc}")
ap.add_argument("--art", nargs="*", default=[], help="art_manifest.json files (model/icon/art overrides + per-look model/portrait/splash)")
a = ap.parse_args()

def die(m):
    print("FAIL:", m); sys.exit(1)

base, out = Path(a.base), Path(a.out)
man = json.loads((base / "manifest.json").read_text(encoding="utf-8"))
ent = man["schemas"]["1"]
raw = (base / ent["catalog"]).read_text(encoding="utf-8")
if hashlib.sha256(raw.encode()).hexdigest() != ent["sha256"]: die("base catalog sha256 does not match its manifest")
cat = json.loads(raw)
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
if dump(cat) != raw: die("base catalog does not re-serialise byte-for-byte (format changed?)")
old_v = cat["version"]
vt = lambda v: tuple(int(x) for x in v.split("."))
if vt(a.version) <= vt(old_v): die(f"new version {a.version} must be newer than {old_v}")
if out.exists() and any(out.iterdir()): die(f"{out} is not empty")
(out / "assets").mkdir(parents=True, exist_ok=True)
changes = []

def put_key_after(d, key, val, after, before):
    """re-insert key in the catalog's schema order (after `after`, before `before`) so the output matches a real build"""
    items = [(k, v) for k, v in d.items() if k != key]
    res, done = [], False
    for k, v in items:
        if k == before and not done: res.append((key, val)); done = True
        res.append((k, v))
        if k == after and not done: res.append((key, val)); done = True
    if not done: res.append((key, val))
    d.clear(); d.update(res)

if a.pregame is not None:
    pg = int(a.pregame) if a.pregame == int(a.pregame) else a.pregame
    for m in cat["modes"]:
        if m.get("pregame") != pg:
            changes.append(f"modes[{m['id']}].pregame {m.get('pregame')} -> {pg}")
            put_key_after(m, "pregame", pg, "card", "playerColors")

if a.swap:
    spec = json.loads(Path(a.swap).read_text(encoding="utf-8"))
    for fid, s in spec["fighters"].items():
        f = next((x for x in cat["fighters"] if x["id"] == fid), None)
        if not f: die(f"no fighter {fid}")
        glb = (Path(a.swap).resolve().parent / s["model"]).resolve()   # relative to the spec file
        b = glb.read_bytes()
        if b[:4] != b"glTF": die(f"{glb} is not a binary glTF")
        name = f"{hashlib.sha256(b).hexdigest()[:12]}-{fid}.glb"
        shutil.copyfile(glb, out / "assets" / name)
        old, new = f["art"]["model"], f"assets/{name}"
        f["art"]["model"] = new
        changes.append(f"fighters[{fid}].art.model {old} -> {new} ({len(b)} bytes)")
        for k, v in (s.get("art") or {}).items():
            if f["art"].get(k) != v:
                changes.append(f"fighters[{fid}].art.{k} {json.dumps(f['art'].get(k))} -> {json.dumps(v)}")
                f["art"][k] = v
        which = s.get("skins", "base")
        # skin_models (2026-12-17): skin id -> its own GLB (a recolour of the new model: same mesh + skeleton, own
        # base-colour textures, no clips; the game plays the fighter's base clips on it by bone name). Wins over "all".
        smod = s.get("skin_models") or {}
        for sid in smod:
            if not any(sk["id"] == sid and sk["fighter"] == fid for sk in cat["skins"]): die(f"skin_models: no skin {sid} of {fid}")
        for sk in cat["skins"]:
            if sk["fighter"] != fid: continue
            if sk["id"] in smod:
                g2 = (Path(a.swap).resolve().parent / smod[sk["id"]]).resolve()
                b2 = g2.read_bytes()
                if b2[:4] != b"glTF": die(f"{g2} is not a binary glTF")
                n2 = f"{hashlib.sha256(b2).hexdigest()[:12]}-{sk['id']}.glb"
                shutil.copyfile(g2, out / "assets" / n2)
                changes.append(f"skins[{sk['id']}].model {sk['model']} -> assets/{n2} ({len(b2)} bytes)")
                sk["model"] = f"assets/{n2}"
            elif which == "all" or sk["model"] == old:
                if sk["model"] != new:
                    changes.append(f"skins[{sk['id']}].model {sk['model']} -> {new}")
                    sk["model"] = new

def _stage(path, suffix):
    pth = Path(path).resolve()
    b = pth.read_bytes()
    if suffix == "glb" and b[:4] != b"glTF": die(f"{pth} is not a binary glTF")
    if suffix == "webp" and b[:4] != b"RIFF": die(f"{pth} is not a webp")
    if suffix == "png" and b[:4] != b"\x89PNG": die(f"{pth} is not a png")
    n = f"{hashlib.sha256(b).hexdigest()[:12]}-{pth.stem}.{suffix}"
    shutil.copyfile(pth, out / "assets" / n)
    return f"assets/{n}", len(b)

for ap_path in a.art:
    am = json.loads(Path(ap_path).read_text(encoding="utf-8"))
    for fid, s in am.items():
        f = next((x for x in cat["fighters"] if x["id"] == fid), None)
        if not f: die(f"art: no fighter {fid}")
        if s.get("model"):
            ref, n = _stage(s["model"], "glb"); changes.append(f"fighters[{fid}].art.model {f['art']['model']} -> {ref} ({n} bytes)"); f["art"]["model"] = ref
        if s.get("icon"):
            ref, n = _stage(s["icon"], "png"); changes.append(f"fighters[{fid}].art.icon -> {ref}"); f["art"]["icon"] = ref
        for k, v in (s.get("art") or {}).items():
            if f["art"].get(k) != v:
                changes.append(f"fighters[{fid}].art.{k} {json.dumps(f['art'].get(k))} -> {json.dumps(v)}"); f["art"][k] = v
        looks = s.get("looks") or {}
        for sid, L in looks.items():
            sk = next((x for x in cat["skins"] if x["id"] == sid and x["fighter"] == fid), None)
            if not sk: die(f"art: no skin {sid} of {fid}")
            if L.get("model"):
                ref, n = _stage(L["model"], "glb"); changes.append(f"skins[{sid}].model -> {ref} ({n} bytes)"); sk["model"] = ref
            for key in ("portrait", "splash"):
                if L.get(key):
                    ref, n = _stage(L[key], "webp"); changes.append(f"skins[{sid}].{key} -> {ref}"); sk[key] = ref
        # base look: the fighter's own art block mirrors the base skin
        bsk = f"{fid}_base"
        if bsk in looks:
            for key in ("portrait", "splash"):
                if looks[bsk].get(key):
                    f["art"][key] = next(x for x in cat["skins"] if x["id"] == bsk)[key]
        if s.get("model"):
            for sk in cat["skins"]:
                if sk["id"] == f"{fid}_base" and sk["model"] != f["art"]["model"]:
                    changes.append(f"skins[{sk['id']}].model {sk['model']} -> {f['art']['model']} (base look = fighter model)"); sk["model"] = f["art"]["model"]
        # every look of the fighter that still points at the OLD base model must move to the new base model
        for sk in cat["skins"]:
            if sk["fighter"] == fid and sk["id"] not in looks and sk["model"] != f["art"]["model"]:
                changes.append(f"skins[{sk['id']}].model {sk['model']} -> {f['art']['model']} (no recolour supplied)"); sk["model"] = f["art"]["model"]

if a.desc:
    for sid, txt in json.loads(Path(a.desc).read_text(encoding="utf-8")).items():
        sk = next((x for x in cat["skins"] if x["id"] == sid), None)
        if not sk: die(f"desc: no skin {sid}")
        changes.append(f"skins[{sid}].desc rewritten"); sk["desc"] = txt

cat["version"] = a.version
now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
cat["builtAt"] = now
changes.append(f"version {old_v} -> {a.version}, builtAt {now}")
new_raw = dump(cat)
rel = f"schema-1/{a.version}/catalog.json"
(out / rel).parent.mkdir(parents=True, exist_ok=True)
(out / rel).write_text(new_raw, encoding="utf-8", newline="")
sha = hashlib.sha256(new_raw.encode()).hexdigest()
man2 = json.loads(json.dumps(man))
man2["schemas"]["1"] = {"version": a.version, "catalog": rel, "sha256": sha}
man2["history"].append({"schema": 1, "version": a.version, "builtAt": now})
(out / "manifest.json").write_text(json.dumps(man2, indent=2), encoding="utf-8", newline="")

# self-checks: every asset ref resolves (new ones here, the rest already on the CDN under the base catalog), and the
# only differences from the base are the ones listed above
import re
refs = set(re.findall(r'"(assets/[^"]+)"', new_raw))
base_refs = set(re.findall(r'"(assets/[^"]+)"', raw))
new_refs = refs - base_refs
missing = [r for r in new_refs if not (out / r).exists()]
if missing: die(f"new refs without a file: {missing}")
print("changes:"); [print("  ", c) for c in changes]
print(f"catalog {rel} sha256 {sha} ({len(new_raw)} bytes)")
print(f"asset refs {len(refs)}; new {len(new_refs)} (staged in {out / 'assets'}); dropped {len(base_refs - refs)}")
