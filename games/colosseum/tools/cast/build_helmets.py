"""Gladiator helmets for the new cast (lane "helmets").

Two runtimes, one file:

  System Python (Meshy generation, resumable, credit-gated):
    python tools/cast/build_helmets.py status
    python tools/cast/build_helmets.py meshy [name ...] [--dry-run]

  Blender 5.1 headless (build, fit, look):
    blender -b --python tools/cast/build_helmets.py -- build [name ...]
    blender -b --python tools/cast/build_helmets.py -- fit [slug ...]
    blender -b --python tools/cast/build_helmets.py -- look <file.glb> <out.png>

Outputs: assets/props/helmets/<name>.glb, assets/props/helmets/helmets.json,
state: assets/props/helmets/_gen_state.json (Meshy task ids), scratch: tools/cast/_work/helmets/.
See tools/cast/README.md "Helmets" and progress_helmets.md.
"""
import collections
import json
import math
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent                  # tools/cast
GAME = HERE.parent.parent                               # games/colosseum
OUT = GAME / "assets" / "props" / "helmets"
STATE = OUT / "_gen_state.json"
MANIFEST = OUT / "helmets.json"
WORK = HERE / "_work" / "helmets"
QC = HERE / "qc"
BODIES = GAME / "assets" / "cast"
BLENDER = r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"

# ------------------------------------------------------------------------------------------------
# The seven helmets. `wearers` = bodies that wear it (the fit is computed for each).
# `source`: "galea" = rebuilt from the existing assets/props/galea_murmillo.glb (no generation);
#           "meshy" = text-to-3D preview + refine (WORK/<name>_high.glb once downloaded).
# `metal`: material class -> metalness/roughness factors (PRESENTATION_DIRECTION 4.1 table).
# ------------------------------------------------------------------------------------------------
HELMETS = {
    "murmillo": {
        "wearers": ["murmillo"], "source": "galea", "metal": "bronze",
        "prompt": None,
    },
    "secutor": {
        "wearers": ["secutor", "scissor"], "source": "meshy", "metal": "iron",
        "prompt": ("A Roman secutor gladiator helmet: a completely smooth, rounded, egg-shaped closed "
                   "iron helmet that covers the whole head and face, only TWO SMALL ROUND EYE HOLES in "
                   "the face, a LOW smooth rounded fin running front to back over the top, a short "
                   "flared neck guard at the back, no brim, no grille, no plume, nothing sticking out. "
                   "Forged dark polished iron with hammer marks and a few dents. Museum reproduction. "
                   "Single object on a plain background, upright as if worn, face toward the camera."),
    },
    "thraex": {
        "wearers": ["thraex"], "source": "meshy", "metal": "bronze",
        "prompt": ("A Roman thraex gladiator helmet: bronze, with a BROAD flat BRIM all around, a tall "
                   "crest on top ending in a sculpted GRIFFIN HEAD that curves FORWARD over the brow, a "
                   "closed face guard made of a perforated bronze GRILLE visor with round holes. Worn "
                   "bronze with patina, museum reproduction. Single object on a plain background, "
                   "upright as if worn, face toward the camera."),
    },
    "hoplomachus": {
        "wearers": ["hoplomachus"], "source": "meshy", "metal": "bronze",
        "prompt": ("A Roman hoplomachus gladiator helmet: bronze, with a broad BRIM all around, a closed "
                   "face guard with a perforated GRILLE visor, and a TALL UPRIGHT crest of FEATHERS "
                   "(a tall feather plume) rising straight up from the top of the bowl. Worn bronze, "
                   "museum reproduction. Single object on a plain background, upright as if worn, "
                   "face toward the camera."),
    },
    "provocator": {
        "wearers": ["provocator"], "source": "meshy", "metal": "iron",
        "prompt": ("A Roman provocator gladiator helmet: a legionary-style rounded iron helmet with NO "
                   "crest, a WIDE flaring NECK GUARD at the back, hinged CHEEK PLATES, and a face guard "
                   "with two ROUND perforated EYE GRILLES. Dark iron with bronze rivets, museum "
                   "reproduction. Single object on a plain background, upright as if worn, face toward "
                   "the camera."),
    },
    "eques": {
        "wearers": ["eques"], "source": "meshy", "metal": "bronze",
        "prompt": ("A Roman eques (cavalry gladiator) helmet: a ROUND bronze bowl with a NARROW brim, a "
                   "closed face VISOR with two round eye grilles, and TWO tall FEATHERS standing up, one "
                   "on each SIDE of the bowl. No central crest. Worn bronze, museum reproduction. "
                   "Single object on a plain background, upright as if worn, face toward the camera."),
    },
    "crupellarius": {
        "wearers": ["crupellarius"], "source": "meshy", "metal": "iron",
        "prompt": ("A closed iron POT HELM of a Gaulish crupellarius gladiator: a tall rounded iron "
                   "cylinder covering the whole head, a flat FACE PLATE PIERCED with many small breathing "
                   "holes and two narrow eye slits, horizontal RIVETED iron BANDS around it. Dark rusty "
                   "iron, heavy and crude. Single object on a plain background, upright as if worn, face "
                   "toward the camera."),
    },
}
BODY_HELMET = {s: n for n, h in HELMETS.items() for s in h["wearers"]}
# A variant is a runtime tint of another helmet file (no file of its own). The scissor wears the
# secutor shape in blackened iron (PRESENTATION_DIRECTION 4.4). The bench applies it as
# material.color = tint (multiplies the baked base colour) and roughness factor.
VARIANTS = {"scissor": {"base": "secutor", "wearer": "scissor", "tint": [0.34, 0.33, 0.32], "roughness": 1.25,
                        "note": "blackened iron: multiply baseColor by tint, roughness factor 1.25 over the baked map"}}
SHOT_HELMET = {v["wearer"]: k for k, v in VARIANTS.items()}

# PRESENTATION_DIRECTION 4.1: bronze 0xc9a063 rough 0.32-0.42 metal 1; iron 0x8e9196 rough 0.38-0.50.
METAL = {"bronze": {"metallic": 1.0, "roughness": 0.38}, "iron": {"metallic": 1.0, "roughness": 0.46}}
TRI_BUDGET = 3500
TEX = 512
HEAD_W_REF = 0.23            # helmet file convention: sized for a 0.23 m-wide head at scale 1

# Meshy cost / gate. 2026-11-30 (second lane): the old "leave >= 500" floor is lifted. A piece is
# started only when the live balance covers its WHOLE remaining cost (preview + refine + remesh), the
# balance is re-read before every paid call (another lane may share the account), and a piece gets at
# most MAX_ATTEMPTS previews. Prices: docs.meshy.ai/en/api/pricing (read 2026-11-30): preview
# meshy-7.1 20, refine (2k) 10, remesh 5.
COST = {"preview": 20, "refine": 10, "remesh": 5}
MAX_ATTEMPTS = 3
MESHY_ORDER = ["thraex", "secutor", "crupellarius", "hoplomachus", "provocator", "eques"]
REMESH_TRIS = 3300

CONVENTIONS = {
    "units": "metres", "up": "+Y", "forward": "+Z (the face)", "left": "+X",
    "file_origin": "centre of the head cavity: 0.115 m below the inside of the dome, centred on the inner wall ring at that level",
    "file_scale": "scale 1 fits a head 0.23 m wide (inner cavity width 0.242 m at the origin level)",
    "attach_bone": "mixamorigHead (three.js name; glTF node 'mixamorig:Head')",
    "attach": "holder = new Group(); holder.position/quaternion/scale = fits[slug].local; holder.add(helmet scene); headBone.add(holder). "
              "local is relative to the Head bone's BIND frame (inverse of skin.boneInverses[head]); bodies at scale 1, no Actor re-normalisation.",
    "hide": "drop the body triangles fits[slug].hide describes (rule recomputable from skinIndex/skinWeight + bind positions; "
            "runs are triangle indices in the decoded index buffer, verified identical in three.js on all seven bodies)",
    "death_ground": "see tools/cast/viewer.js helmetSettle(): pitch <= 20 deg about the helmet X axis, then lift; or knock the helmet off at death",
    "material": "one MeshStandardMaterial: baseColor + normal 512 WebP, metallic/roughness factors, no emissive; needs scene.environment (metal)",
}


def log(*a):
    print("[helmets]", *a, flush=True)


def read_json(p, default):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def write_json(p, obj):
    Path(p).parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(str(p) + ".tmp")
    tmp.write_text(json.dumps(obj, indent=1), encoding="utf-8")
    os.replace(tmp, p)


def merge_manifest(update):
    m = read_json(MANIFEST, {})
    for k, v in update.items():
        if isinstance(v, dict) and isinstance(m.get(k), dict):
            for k2, v2 in v.items():
                if isinstance(v2, dict) and isinstance(m[k].get(k2), dict):
                    m[k][k2].update(v2)
                else:
                    m[k][k2] = v2
        else:
            m[k] = v
    write_json(MANIFEST, m)
    return m


# ================================================================================================
# Meshy (system Python only)
# ================================================================================================
MESHY = "https://api.meshy.ai"


def _meshy_key():
    cfg = Path(os.path.expandvars("%APPDATA%")) / "Nomi" / "api_config.json"
    return json.loads(cfg.read_text(encoding="utf-8"))["meshy"]["api_key"]


def api(path, body=None, timeout=120):
    import urllib.error
    import urllib.request
    req = urllib.request.Request(
        MESHY + path, data=json.dumps(body).encode() if body is not None else None,
        method="POST" if body is not None else "GET",
        headers={"Authorization": f"Bearer {_meshy_key()}", "Content-Type": "application/json"})
    try:
        return json.loads(urllib.request.urlopen(req, timeout=timeout).read().decode())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code} {path}: {e.read().decode('utf-8', 'replace')[:300]}") from None


def balance():
    return api("/openapi/v1/balance")["balance"]


def piece_cost(rec):
    """Credits still needed to finish one piece (preview + refine + remesh)."""
    if rec.get("low_glb") and rec.get("high_glb"):
        return 0
    return (0 if rec.get("prev_id") else COST["preview"]) + (0 if rec.get("ref_id") else COST["refine"]) +         (0 if rec.get("remesh_id") else COST["remesh"])


def log_balance(st, bal, note):
    st.setdefault("_balance_log", []).append({"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "balance": bal, "note": note})
    write_json(STATE, st)


def paid(st, name, kind, need_total, body_path, body):
    """One paid call: re-read the balance first; refuse when it no longer covers the rest of the piece."""
    bal = balance()
    log_balance(st, bal, f"before {name} {kind} (piece still needs {need_total})")
    if bal < need_total:
        log(f"GATE: balance {bal} < {need_total} still needed for {name} -- no call made")
        return None
    tid = api(body_path, body)["result"]
    log(f"{name} {kind} task {tid} (balance before {bal})")
    return tid


def download(url, dst, timeout=420):
    import urllib.request
    with urllib.request.urlopen(url, timeout=timeout) as r, dst.open("wb") as f:
        f.write(r.read())
    return dst


def meshy(names, stage, dry):
    """stage: preview (stop to look at the thumbnail) | finish (refine + remesh + downloads) | all."""
    st = read_json(STATE, {})
    WORK.mkdir(parents=True, exist_ok=True)
    bal = balance()
    log_balance(st, bal, f"meshy {stage} {names} dry={dry}")
    for n in names:
        rec = st.setdefault(n, {})
        need = piece_cost(rec)
        log(f"{n}: balance {bal}, piece still needs {need}, attempts {len(rec.get('attempts', []))}/{MAX_ATTEMPTS}")
        if dry or need == 0:
            continue
        if bal < need:
            log(f"{n}: GATE -- balance {bal} does not cover the whole piece ({need}); stop (modelled in Blender instead)")
            return 2
        if not rec.get("prev_id"):
            if len(rec.get("attempts", [])) >= MAX_ATTEMPTS:
                log(f"{n}: {MAX_ATTEMPTS} attempts used -- stop")
                return 3
            tid = paid(st, n, "preview", need, "/openapi/v2/text-to-3d", {
                "mode": "preview", "prompt": HELMETS[n]["prompt"], "ai_model": "latest",
                "topology": "triangle", "target_polycount": 60000, "should_remesh": True})
            if not tid:
                return 2
            rec["prev_id"] = tid
            rec.setdefault("attempts", []).append({"prev_id": tid, "ts": time.strftime("%Y-%m-%dT%H:%M:%S")})
            write_json(STATE, st)
        prev = poll(f"/openapi/v2/text-to-3d/{rec['prev_id']}", n + " preview")
        rec["preview_credits"] = prev.get("consumed_credits")
        k = len(rec.get("attempts", []))
        if prev.get("thumbnail_url"):
            download(prev["thumbnail_url"], WORK / f"{n}_preview_a{k}.png", 120)
        if prev.get("model_urls", {}).get("glb"):
            download(prev["model_urls"]["glb"], WORK / f"{n}_preview_a{k}.glb")
        write_json(STATE, st)
        log(f"{n}: preview a{k} ready -> {WORK / f'{n}_preview_a{k}.png'}")
        if stage == "preview":
            continue
        if not rec.get("ref_id"):
            body = {"mode": "refine", "preview_task_id": rec["prev_id"], "enable_pbr": True}
            if HELMETS[n].get("texture_prompt"):
                body["texture_prompt"] = HELMETS[n]["texture_prompt"][:800]
            tid = paid(st, n, "refine", piece_cost(rec), "/openapi/v2/text-to-3d", body)
            if not tid:
                return 2
            rec["ref_id"] = tid
            write_json(STATE, st)
        ref = poll(f"/openapi/v2/text-to-3d/{rec['ref_id']}", n + " refine")
        rec["refine_credits"] = ref.get("consumed_credits")
        if not rec.get("high_glb"):
            download(ref["model_urls"]["glb"], WORK / f"{n}_high.glb")
            rec["high_glb"] = f"{n}_high.glb"
            write_json(STATE, st)
        if not rec.get("remesh_id"):
            tid = paid(st, n, "remesh", piece_cost(rec), "/openapi/v1/remesh", {
                "input_task_id": rec["ref_id"], "topology": "triangle", "target_polycount": REMESH_TRIS,
                "target_formats": ["glb"]})
            if not tid:
                return 2
            rec["remesh_id"] = tid
            write_json(STATE, st)
        rm = poll(f"/openapi/v1/remesh/{rec['remesh_id']}", n + " remesh")
        rec["remesh_credits"] = rm.get("consumed_credits")
        download(rm["model_urls"]["glb"], WORK / f"{n}_low.glb")
        rec["low_glb"] = f"{n}_low.glb"
        rec["remesh_textures"] = bool(rm.get("texture_urls"))
        write_json(STATE, st)
        bal = balance()
        log_balance(st, bal, f"after {n}")
        log(f"{n}: high + remeshed low downloaded; balance now {bal}")
    return 0


def reject_preview(name, why):
    """Drop the current preview (bad shape) so the next `meshy` call makes a new attempt."""
    st = read_json(STATE, {})
    rec = st.get(name, {})
    if rec.get("ref_id"):
        raise SystemExit("already refined -- not rejecting")
    for a in rec.get("attempts", []):
        if a["prev_id"] == rec.get("prev_id"):
            a["rejected"] = why
    rec.pop("prev_id", None)
    write_json(STATE, st)
    log(name, "preview rejected:", why)


def poll(path, label, timeout_s=1800):
    t0, last = time.time(), None
    while time.time() - t0 < timeout_s:
        t = api(path)
        s = (t.get("status"), t.get("progress"))
        if s != last:
            log(label, *s)
            last = s
        if t.get("status") == "SUCCEEDED":
            return t
        if t.get("status") in ("FAILED", "CANCELED", "EXPIRED"):
            raise RuntimeError(f"{label}: {t.get('status')} {t.get('task_error')}")
        time.sleep(8)
    raise RuntimeError(label + " poll timeout")


def status():
    st = read_json(STATE, {})
    bal = balance()
    for n, h in HELMETS.items():
        rec = st.get(n, {})
        built = (OUT / f"{n}.glb").exists()
        log(f"{n:13s} source={h['source']:5s} attempts={len(rec.get('attempts', []))} prev={bool(rec.get('prev_id'))} "
            f"ref={bool(rec.get('ref_id'))} remesh={bool(rec.get('remesh_id'))} built={built} still_needs={piece_cost(rec) if h['source'] == 'meshy' else 0}")
    log(f"balance {bal}")


# ================================================================================================
# Blender stages
# ================================================================================================
try:
    import bpy                      # noqa: F401
    import bmesh                    # noqa: F401
    from mathutils import Matrix, Vector, Quaternion
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

# ---- BLENDER-STAGES-BEGIN ----
# Blender is Z-up; glTF (+Y up, faces +Z) maps to Blender (x, -z_gltf -> y, y_gltf -> z):
# a helmet facing glTF +Z faces Blender -Y.
def g2b(v):
    return Vector((v[0], -v[2], v[1]))


def b2g(v):
    return (v[0], v[2], -v[1])


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return [o for o in bpy.data.objects if o not in before]


def join_meshes(objs, name):
    """World-bake every imported mesh into one object (Meshy wraps output in scaled pivots)."""
    meshes = [o for o in objs if o.type == "MESH"]
    for o in meshes:
        o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        o.parent = None
        o.matrix_world = Matrix.Identity(4)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    for o in objs:
        if o.name in bpy.data.objects and o.type != "MESH":
            bpy.data.objects.remove(o)
    return ob


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def bbox(ob):
    pts = [ob.matrix_world @ v.co for v in ob.data.vertices]
    return (Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)]))


def set_engine(sc, want):
    for n in want:                 # the class enum lists only built-in engines: try each instead
        try:
            sc.render.engine = n
            return n
        except TypeError:
            pass
    raise RuntimeError(f"no engine in {want}")


def look_rig(sc, size):
    set_engine(sc, ["BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"])
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    w = bpy.data.worlds.new("look")
    sc.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.42, 0.50, 0.58, 1)
    bg.inputs[1].default_value = 0.9
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.5
    sun.data.angle = math.radians(1.0)
    sun.rotation_euler = (math.radians(42), 0, math.radians(-35))   # high, front-left (hard afternoon sun)
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def aim(cam, eye, target):
    cam.location = eye
    d = (target - eye).normalized()
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def render_views(objs, out, views, size=384, cols=2, title=None):
    """Render `views` [(azimuth_deg, elev_deg, dist_scale)] of objs into one sheet (<= 768 px)."""
    import numpy as np
    sc = bpy.context.scene
    cam = look_rig(sc, size)
    pts = [o.matrix_world @ v.co for o in objs if o.type == "MESH" for v in o.data.vertices]
    mn = Vector([min(p[i] for p in pts) for i in range(3)])
    mx = Vector([max(p[i] for p in pts) for i in range(3)])
    c, r = (mn + mx) / 2, (mx - mn).length / 2
    cam.data.lens = 50
    rows = math.ceil(len(views) / cols)
    sheet = np.zeros((rows * size, cols * size, 4), dtype=np.float32)
    tmp = WORK / "_look_cell.png"
    WORK.mkdir(parents=True, exist_ok=True)
    for i, (az, el, ds) in enumerate(views):
        a, e = math.radians(az), math.radians(el)
        # az 0 = in front of the face (Blender -Y), +az swings toward the wearer's left (+X)
        d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        aim(cam, c + d * r * 2.9 * ds, c)
        sc.render.filepath = str(tmp)
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(str(tmp))
        px = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)
        bpy.data.images.remove(img)
        rr, cc = i // cols, i % cols
        sheet[(rows - 1 - rr) * size:(rows - rr) * size, cc * size:(cc + 1) * size] = px
    im = bpy.data.images.new("sheet", cols * size, rows * size, alpha=True)
    im.pixels[:] = sheet.ravel()
    im.filepath_raw = str(Path(out).resolve())       # relative paths silently fail in image.save()
    im.file_format = "PNG"
    im.save()
    log("wrote", out)


def cmd_look(args):
    src, out = args[0], args[1]
    reset()
    objs = import_glb(src)
    ob = join_meshes(objs, "look")
    mn, mx = bbox(ob)
    log(f"{src}: tris {tri_count(ob)} bbox blender min {tuple(round(x, 3) for x in mn)} max {tuple(round(x, 3) for x in mx)}")
    render_views([ob], out, [(0, 8, 1), (40, 12, 1), (90, 5, 1), (160, 20, 1)])


# ---------------------------------------------------------------------------------------- build
def weld(ob, dist=2e-4):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    n0 = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    n1 = len(bm.verts)
    bm.to_mesh(ob.data)
    bm.free()
    return n0, n1


def loose_parts(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    seen, parts = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, comp = [v], []
        seen.add(v.index)
        while stack:
            x = stack.pop()
            comp.append(x.index)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y.index not in seen:
                    seen.add(y.index)
                    stack.append(y)
        parts.append(comp)
    bm.free()
    return parts


def remove_stand(ob):
    """Meshy 'museum reproduction' prompts can add a display pole under the helmet: a welded loose
    part that reaches the lowest point and is narrow (< 25 % of the helmet's width and depth)."""
    co = [v.co.copy() for v in ob.data.vertices]
    mn, mx = bbox(ob)
    W, D = mx.x - mn.x, mx.y - mn.y
    kill = []
    for comp in loose_parts(ob):
        pts = [co[i] for i in comp]
        cmn = Vector([min(p[i] for p in pts) for i in range(3)])
        cmx = Vector([max(p[i] for p in pts) for i in range(3)])
        if cmn.z <= mn.z + 1e-4 and (cmx.x - cmn.x) < 0.25 * W and (cmx.y - cmn.y) < 0.25 * D:
            kill += comp
    if kill:
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.verts[i] for i in kill], context="VERTS")
        bm.to_mesh(ob.data)
        bm.free()
    return len(kill)


def make_bvh(ob):
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.transform(ob.matrix_world)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def ring(bvh, c, z, n=72, reach=10.0):
    """Horizontal rays from (c.x, c.y, z): first-hit points (None where the ray escapes)."""
    hits = []
    for k in range(n):
        a = 2 * math.pi * k / n
        d = Vector((math.cos(a), math.sin(a), 0))
        loc = bvh.ray_cast(Vector((c.x, c.y, z)), d, reach)[0]
        hits.append(loc)
    return hits


def cavity(ob, ref_w=HEAD_W_REF, clear=0.006):
    """Measure the head cavity of a hollow helmet (Blender coords, source units).

    apex  = highest first hit of upward rays from below (the inside of the dome);
    origin level z0 = apex - (ref_w/2)/s;  s = (ref_w + 2*clear) / inner width at z0 (fixed point);
    origin x/y = centre of the inner wall ring at z0 (x from the side rays, y from front/back rays).
    """
    bvh = make_bvh(ob)
    mn, mx = bbox(ob)
    hits = []
    N = 61
    for i in range(N):
        for j in range(N):
            x = mn.x + (i + 0.5) / N * (mx.x - mn.x)
            y = mn.y + (j + 0.5) / N * (mx.y - mn.y)
            loc = bvh.ray_cast(Vector((x, y, mn.z - 0.01)), Vector((0, 0, 1)), 100)[0]
            if loc is not None:
                hits.append((loc.z, x, y))
    # The dome ceiling is the 95th percentile of first-hit heights, not the max: a crest is often a
    # hollow part whose base leaves a small hole in the dome, and rays through it reach the crest top.
    zs = sorted(h[0] for h in hits)
    az = zs[int(0.95 * (len(zs) - 1))]
    near = [h for h in hits if az - 0.12 * (az - mn.z) <= h[0] <= az + 0.01 * (mx.z - mn.z)]
    apex = Vector((sum(h[1] for h in near) / len(near), sum(h[2] for h in near) / len(near), az))

    def measure(z):
        hs = ring(bvh, apex, z)
        xs = [h.x for h in hs if h is not None]
        ys = [h.y for h in hs if h is not None]
        side = [h for k, h in enumerate(hs) if h is not None and (k <= 9 or 27 <= k <= 45 or k >= 63)]
        w = (max(h.x for h in side) - min(h.x for h in side)) if side else 0
        open_n = sum(1 for h in hs if h is None)
        return w, (min(xs) + max(xs)) / 2 if xs else apex.x, (min(ys) + max(ys)) / 2 if ys else apex.y, \
            (max(ys) - min(ys)) if ys else 0, open_n

    s = (ref_w + 2 * clear) / max(measure(apex.z - 0.3 * (apex.z - mn.z))[0], 1e-6)
    for it in range(40):
        z0 = apex.z - (ref_w / 2) / s
        w = measure(z0)[0]
        s_new = (ref_w + 2 * clear) / max(w, 1e-6)
        if abs(s_new - s) < 1e-5 * s:
            break
        s = 0.5 * (s + s_new)            # damped: w(z) is steep under the dome
    log(f"cavity: fixed point after {it + 1} iterations, s {s:.5f}")
    z0 = apex.z - (ref_w / 2) / s
    w, cx, cy, d, open_n = measure(z0)
    return {"scale": s, "origin": Vector((cx, cy, z0)), "apex": apex, "inner_w": w, "inner_d": d,
            "open_rays_at_origin": open_n}


def find_bsdf(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def tex_feeding(sock):
    """Walk back from a socket to the image texture that feeds it (through mix/separate nodes)."""
    seen = set()
    stack = [l.from_node for l in sock.links]
    while stack:
        n = stack.pop()
        if n in seen:
            continue
        seen.add(n)
        if n.type == "TEX_IMAGE":
            return n
        for i in n.inputs:
            stack += [l.from_node for l in i.links]
    return None


def bake_setup(sc):
    import addon_utils
    addon_utils.enable("cycles", default_set=True)      # factory settings start without the add-on
    set_engine(sc, ["CYCLES"])
    sc.cycles.device = "CPU"
    sc.cycles.samples = 8
    sc.render.bake.margin = 8
    sc.render.bake.margin_type = "EXTEND"


def build_one(name):
    h = HELMETS[name]
    if h["source"] == "galea":
        src = GAME / "assets" / "props" / "galea_murmillo.glb"
    else:
        rec = read_json(STATE, {}).get(name, {})
        src = WORK / rec.get("high_glb", f"{name}_high.glb")
    if not src.exists():
        log(f"{name}: no source ({src.name}) -- generate it first (python build_helmets.py meshy {name})")
        return None
    reset()
    sc = bpy.context.scene
    high = join_meshes(import_glb(src), "high")
    tris_src = tri_count(high)
    n0, n1 = weld(high)
    stand = remove_stand(high)
    rot = h.get("rotZ_deg", 0)
    if rot:
        high.data.transform(Matrix.Rotation(math.radians(rot), 4, "Z"))
    cav = cavity(high)
    s, o = cav["scale"], cav["origin"]
    T = Matrix.Diagonal((s, s, s, 1)) @ Matrix.Translation(-o)
    high.data.transform(T)              # now in helmet units: origin = cavity centre, metres for a 0.23 m head
    log(f"{name}: src tris {tris_src}, welded {n0}->{n1} verts, stand verts removed {stand}, scale {s:.4f}, "
        f"inner w {cav['inner_w'] * s:.3f} d {cav['inner_d'] * s:.3f} m, apex {(cav['apex'].z - o.z) * s:.3f} m above origin")
    mn, mx = bbox(high)

    # ---- low: collapse to budget (welded, so no cracks at UV seams), then fresh UVs
    low = high.copy()
    low.data = high.data.copy()
    low.name = name
    sc.collection.objects.link(low)
    target = h.get("tri_target", TRI_BUDGET - 120)
    ratio = target / tri_count(high)
    for _ in range(8):
        tmp = low.data.copy()
        m = low.modifiers.new("dec", "DECIMATE")
        m.decimate_type = "COLLAPSE"
        m.ratio = ratio
        m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = low
        bpy.ops.object.modifier_apply(modifier=m.name)
        t = tri_count(low)
        if t <= TRI_BUDGET:
            break
        low.data = tmp                   # overshoot: retry from the full mesh with a smaller ratio
        ratio *= 0.97 * target / t
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(low.data)
    bm.free()
    while low.data.uv_layers:
        low.data.uv_layers.remove(low.data.uv_layers[0])
    low.data.uv_layers.new(name="UVMap")
    low.data.materials.clear()
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.006, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    for p in low.data.polygons:
        p.use_smooth = True
    tris = tri_count(low)

    # ---- bake base colour (emission trick) + tangent normal from the high mesh, at 2x then halved
    bake_setup(sc)
    B = TEX * 2
    img_c = bpy.data.images.new(name + "_basecolor", B, B, alpha=False)
    img_n = bpy.data.images.new(name + "_normal", B, B, alpha=False, float_buffer=False)
    img_n.colorspace_settings.name = "Non-Color"
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    tn = nt.nodes.new("ShaderNodeTexImage")
    low.data.materials.append(mat)
    for hm in high.data.materials:      # emission = base colour, so EMIT bakes the albedo unlit
        bsdf = find_bsdf(hm)
        src_tex = tex_feeding(bsdf.inputs["Base Color"])
        if src_tex is not None:
            hm.node_tree.links.new(src_tex.outputs["Color"], bsdf.inputs["Emission Color"])
        else:
            bsdf.inputs["Emission Color"].default_value = bsdf.inputs["Base Color"].default_value
        bsdf.inputs["Emission Strength"].default_value = 1.0
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    ext = 0.012 * (mx - mn).length          # cage push-out, relative to the helmet size
    for img, typ in ((img_c, "EMIT"), (img_n, "NORMAL")):
        tn.image = img
        nt.nodes.active = tn
        kw = dict(type=typ, use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=ext * 2.5, margin=8)
        if typ == "NORMAL":
            kw.update(normal_space="TANGENT")
        bpy.ops.object.bake(**kw)
        img.scale(TEX, TEX)
    WORK.mkdir(parents=True, exist_ok=True)
    for img in (img_c, img_n):
        img.filepath_raw = str((WORK / f"{img.name}.png").resolve())
        img.file_format = "PNG"
        img.save()

    # ---- final material: one Principled, base colour + normal, metal/rough factors, no emission
    nt.nodes.remove(tn)
    bsdf = find_bsdf(mat)
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = img_c
    nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
    tnn = nt.nodes.new("ShaderNodeTexImage")
    tnn.image = img_n
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tnn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    mf = METAL[h["metal"]]
    bsdf.inputs["Metallic"].default_value = mf["metallic"]
    bsdf.inputs["Roughness"].default_value = mf["roughness"]
    bsdf.inputs["Emission Strength"].default_value = 0.0
    mat.use_backface_culling = False     # open shells (eye slots, rim) show their inside

    # ---- export exactly one primitive / one material, Draco + WebP like the bodies
    bpy.data.objects.remove(high)
    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    OUT.mkdir(parents=True, exist_ok=True)
    dst = OUT / f"{name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(dst), export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
        export_texcoords=True, export_normals=True, export_tangents=False,
        export_materials="EXPORT", export_image_format="WEBP", export_image_quality=82,
        export_vertex_color="NONE", export_attributes=False, export_skins=False, export_animations=False,
        export_morph=False, export_cameras=False, export_lights=False, export_extras=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12, export_draco_generic_quantization=12)
    # cavity at scale 1 (helmet units), for the fit stage
    cav1 = cavity_in_file(dst)
    rec = {"file": f"assets/props/helmets/{name}.glb", "triangles": tris, "kb": round(dst.stat().st_size / 1024, 1),
           "made_with": "blender-rebuild of the galea" if h["source"] == "galea" else "meshy",
           "source": str(src.relative_to(GAME)).replace("\\", "/") if src.is_relative_to(GAME) else src.name,
           "source_triangles": tris_src, "stand_vertices_removed": stand, "metal": h["metal"],
           "metallic": mf["metallic"], "roughness": mf["roughness"], "textures": {"baseColor": TEX, "normal": TEX},
           "bbox_m": {"min": [round(x, 4) for x in b2g(mn)], "max": [round(x, 4) for x in b2g(mx)]},
           "cavity": cav1}
    # glTF bbox: b2g swaps y/z and flips; recompute properly from min/max corners
    lo, hi = b2g(mn), b2g(mx)
    rec["bbox_m"] = {"min": [round(min(lo[i], hi[i]), 4) for i in range(3)],
                     "max": [round(max(lo[i], hi[i]), 4) for i in range(3)]}
    merge_manifest({"helmets": {name: rec}})
    log(f"{name}: wrote {dst.name} {rec['kb']} KB, {tris} tris, cavity {cav1}")
    return rec


def cavity_in_file(path):
    """Re-measure the shipped file (glTF metres): origin should be ~0, inner width ~0.242."""
    reset()
    ob = join_meshes(import_glb(path), "chk")
    c = cavity(ob)
    o, a = c["origin"], c["apex"]
    return {"scale_check": round(c["scale"], 4), "origin_offset_m": [round(x, 4) for x in b2g(o)],
            "apex_above_origin_m": round(a.z - o.z, 4), "inner_width_m": round(c["inner_w"], 4),
            "inner_depth_m": round(c["inner_d"], 4), "open_rays_at_origin": c["open_rays_at_origin"]}


def cmd_build(args):
    merge_manifest({"conventions": CONVENTIONS})
    names = args or list(HELMETS)
    for n in names:
        rec = build_one(n)
        if rec:
            look_shipped(n)


def look_shipped(name):
    reset()
    ob = join_meshes(import_glb(OUT / f"{name}.glb"), name)
    render_views([ob], QC / f"helmet_{name}_file.png", [(0, 8, 0.8), (35, 12, 0.8), (90, 5, 0.8), (150, 25, 0.8)])


# ------------------------------------------------------------------------------------------ fit
def glb_parse(path):
    import struct
    b = Path(path).read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    j = json.loads(b[20:20 + n])
    off = 20 + n
    blen = struct.unpack_from("<I", b, off)[0]
    return j, b[off + 8: off + 8 + blen]


def bind_worlds(path):
    """{joint name: bind world Matrix (glTF frame)} from the skin's inverseBindMatrices."""
    import struct
    j, binc = glb_parse(path)
    skin = j["skins"][0]
    acc = j["accessors"][skin["inverseBindMatrices"]]
    bv = j["bufferViews"][acc["bufferView"]]
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    out = {}
    for k, node in enumerate(skin["joints"]):
        f = struct.unpack_from("<16f", binc, base + 64 * k)
        ibm = Matrix([f[0:4], f[4:8], f[8:12], f[12:16]]).transposed()     # glTF is column-major
        out[j["nodes"][node]["name"]] = ibm.inverted()
    return out


def body_head(slug):
    """Head vertices of the shipped body (glTF bind-pose metres) + their triangles."""
    path = BODIES / slug / "body.glb"
    reset()
    objs = import_glb(path)
    # the importer also brings an "Icosphere" bone-display mesh: take the skinned one
    me = max((o for o in objs if o.type == "MESH"), key=lambda o: len(o.vertex_groups) * 1e7 + len(o.data.vertices))
    gi = {g.name: g.index for g in me.vertex_groups}
    hg = gi.get("mixamorig:Head")
    ng = gi.get("mixamorig:Neck")
    bw = bind_worlds(path)
    neck_y = bw["mixamorig:Neck"].translation.y
    M = me.matrix_world
    pos, head, hair = [], [], []
    for v in me.data.vertices:
        p = b2g(M @ v.co)
        pos.append(p)
        wh = sum(g.weight for g in v.groups if g.group == hg)
        wn = sum(g.weight for g in v.groups if g.group == ng)
        tot = sum(g.weight for g in v.groups) or 1
        head.append(wh / tot >= 0.5 and p[1] > neck_y)
        # long hair / beard falling past the neck joint is skinned to Head + Neck: candidates for the
        # poke-hide (only ever hidden where they stick out through the shell)
        hair.append((wh + wn) / tot >= 0.5 and p[1] > neck_y - 0.08)
    tris = []
    for poly in me.data.polygons:
        vs = list(poly.vertices)
        for i in range(1, len(vs) - 1):
            tris.append((vs[0], vs[i], vs[i + 1]))
    for o in objs:
        bpy.data.objects.remove(o)
    return {"pos": pos, "head": head, "hair": hair, "tris": tris, "bind": bw, "neck_y": neck_y, "n_verts": len(pos)}


def measure_head(H):
    hv = [H["pos"][i] for i, f in enumerate(H["head"]) if f]
    ys = sorted(p[1] for p in hv)
    top = ys[-1]
    xs = sorted(p[0] for p in hv)
    cx = (xs[len(xs) // 100] + xs[-1 - len(xs) // 100]) / 2
    # skull crown: highest head vertex 2.5-4 cm off the midline (ignores a mohawk / top knot), plus
    # the sagitta of a ~9 cm skull radius at that offset
    off = [p[1] for p in hv if 0.025 <= abs(p[0] - cx) <= 0.04]
    crown = max(off) + (0.09 - math.sqrt(0.09 ** 2 - 0.0325 ** 2)) if off else top
    crown = min(crown, top)
    band = [p for p in hv if crown - 0.13 <= p[1] <= crown - 0.02]
    bx = sorted(p[0] for p in band)
    bz = sorted(p[2] for p in band)
    q = max(1, len(band) // 200)
    W = bx[-1 - q] - bx[q]
    D = bz[-1 - q] - bz[q]
    cz = (bz[q] + bz[-1 - q]) / 2
    cx = (bx[q] + bx[-1 - q]) / 2
    return {"crown_y": crown, "top_y": top, "hair_above_crown_m": top - crown, "width": W, "depth": D,
            "cx": cx, "cz": cz, "n_head_verts": len(hv)}


def place_helmet(name, M_g):
    """Import the shipped helmet and put it at glTF-frame matrix M_g (in Blender coords)."""
    ob = join_meshes(import_glb(OUT / f"{name}.glb"), "helmet_" + name)
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))    # glTF -> Blender
    ob.matrix_world = C @ M_g @ C.inverted()
    bpy.context.view_layer.update()
    return ob


def poke_stats(H, bvh, axis_x, axis_z, y_hide):
    """A head vertex pokes through when the segment from the head's vertical axis (at its height)
    out to the vertex crosses the helmet surface. Counted separately for vertices that stay visible
    (y <= y_hide) and those the runtime hides anyway (y > y_hide). Returns the visible pokers' ids."""
    vis = hid = vis_n = hid_n = 0
    pokers = set()
    for i, f in enumerate(H["head"]):
        if not f:
            continue
        p = H["pos"][i]
        a = g2b((axis_x, p[1], axis_z))
        q = g2b(p)
        d = q - a
        L = d.length
        crossed = L > 1e-6 and bvh.ray_cast(a, d.normalized(), L)[0] is not None
        if p[1] > y_hide:
            hid_n += 1
            hid += crossed
        else:
            vis_n += 1
            vis += crossed
            if crossed:
                pokers.add(i)
    return {"visible_verts": vis_n, "visible_poking": vis, "hidden_verts": hid_n, "hidden_poking": hid}, pokers


def runs_of(ids):
    runs, start, prev = [], None, None
    for k in sorted(ids):
        if start is None:
            start = prev = k
        elif k == prev + 1:
            prev = k
        else:
            runs.append([start, prev - start + 1])
            start = prev = k
    if start is not None:
        runs.append([start, prev - start + 1])
    return runs


def hide_level(bvh, axis_x, axis_z, crown, floor_y):
    """Lowest height from which every level up to the crown is fully enclosed by the helmet
    (72 horizontal rays from the head axis all hit it)."""
    y = crown
    last_closed = crown
    while y > floor_y:
        hs = ring(bvh, g2b((axis_x, 0, axis_z)), y, n=72, reach=0.5)
        if any(h is None for h in hs):
            break
        last_closed = y
        y -= 0.005
    return last_closed


def fit_one(slug, name, proof=False):
    H = body_head(slug)
    m = measure_head(H)
    hm = read_json(MANIFEST, {}).get("helmets", {}).get(name)
    if not hm or not (OUT / f"{name}.glb").exists():
        return {"helmet": name, "head": {k: round(v, 4) if isinstance(v, float) else v for k, v in m.items()},
                "status": "pending: helmet not built"}
    cav = hm["cavity"]
    inner_w, inner_d, apex = cav["inner_width_m"], cav["inner_depth_m"], cav["apex_above_origin_m"]
    clear = 0.006
    s = max((m["width"] + 2 * clear) / inner_w, (m["depth"] + 2 * clear) / max(inner_d, 1e-6) if inner_d > 0.15 else 0)
    bw = H["bind"]["mixamorig:Head"]
    best = None
    # Grow the scale at most 3 x 2.5 % for skin poking through the shell (ears through cheek guards,
    # nose through the visor). Hair that still sticks out is hidden instead (see hide.runs_poke):
    # scaling a helmet up to swallow a mane makes it a bucket.
    for step in range(4):
        oy = m["crown_y"] + 0.004 - apex * s
        M_g = Matrix.Translation(Vector((m["cx"], oy, m["cz"]))) @ Matrix.Diagonal((s, s, s, 1))
        hob = place_helmet(name, M_g)
        bvh = make_bvh(hob)
        yh = hide_level(bvh, m["cx"], m["cz"], m["crown_y"], H["neck_y"]) + 0.01
        st, pokers = poke_stats(H, bvh, m["cx"], m["cz"], yh)
        bpy.data.objects.remove(hob)
        best = (s, oy, M_g, yh, st, pokers)
        if st["visible_poking"] <= max(3, 0.004 * st["visible_verts"]) or step == 3:
            break
        s *= 1.025
    s, oy, M_g, yh, st, pokers = best
    # Hair and beard that stick out through the shell (head- or neck-skinned, any height): a
    # triangle is hidden when ANY of its vertices is outside -- hiding only all-outside triangles
    # left torn strands standing out of the crupellarius helm (2026-11-30 bench).
    hob = place_helmet(name, M_g)
    bvh = make_bvh(hob)
    outside = set()
    for i, f in enumerate(H["hair"]):
        if not f:
            continue
        p = H["pos"][i]
        if p[1] > yh:                 # under the closed bowl: dropped by the "above" rule already
            continue
        a, q = g2b((m["cx"], p[1], m["cz"])), g2b(p)
        d = q - a
        if d.length > 1e-6 and bvh.ray_cast(a, d.normalized(), d.length)[0] is not None:
            outside.add(i)
    bpy.data.objects.remove(hob)
    pokers = set(pokers) | outside
    local = bw.inverted() @ M_g
    loc, rot, sca = local.decompose()
    # runtime hide rule: (a) triangles whose three vertices are Head-dominant and above y_hide (mesh
    # space, bind pose) -- all under the closed bowl; (b) triangles whose three vertices poke out
    # through the shell below y_hide (hair, beard) -- listed by index.
    above = [k for k, t in enumerate(H["tris"]) if all(H["head"][v] and H["pos"][v][1] > yh for v in t)]
    aset = set(above)
    poke_t = [k for k, t in enumerate(H["tris"]) if k not in aset and any(v in pokers for v in t)
              and sum(1 for v in t if H["head"][v] or H["hair"][v]) >= 2]
    # Hair cards are loose islands of the body mesh, and a strand that falls on the shoulders is
    # partly skinned to the spine: hide a whole small island when it pokes out through the shell and
    # most of it is head/neck-skinned (the crupellarius mane and beard under the closed helm).
    par = list(range(H["n_verts"]))

    def root(x):
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    for t in H["tris"]:
        ra = root(t[0])
        for v in t[1:]:
            rb = root(v)
            if rb != ra:
                par[rb] = ra
    comp = collections.defaultdict(list)
    for i in range(H["n_verts"]):
        comp[root(i)].append(i)
    island_hide = set()
    for c, vs in comp.items():
        if len(vs) > 4000 or not any(v in pokers for v in vs):
            continue
        if sum(1 for v in vs if H["head"][v] or H["hair"][v]) >= 0.5 * len(vs):
            island_hide.update(vs)
    if island_hide:
        pset = set(poke_t)
        poke_t = sorted(pset | {k for k, t in enumerate(H["tris"]) if k not in aset and all(v in island_hide for v in t)})
    still = set(pokers)
    for k in poke_t:
        still.difference_update(H["tris"][k])
    pk = None
    if pokers:
        ys = [H["pos"][i][1] for i in pokers]
        zs = [H["pos"][i][2] - m["cz"] for i in pokers]
        pk = {"n": len(pokers), "y_range_below_crown_m": [round(min(ys) - m["crown_y"], 3), round(max(ys) - m["crown_y"], 3)],
              "front_share": round(sum(1 for z in zs if z > 0) / len(zs), 2),
              "triangles_hidden": len(poke_t), "verts_still_visible_outside": len(still)}
    return {
        "helmet": name, "proof_only": proof,
        "attach_bone": "mixamorigHead",
        "local": {"position": [round(x, 5) for x in loc], "quaternion_xyzw": [round(rot.x, 6), round(rot.y, 6), round(rot.z, 6), round(rot.w, 6)],
                  "scale": round(sca.x, 5)},
        "world_bind": {"origin_m": [round(m["cx"], 4), round(oy, 4), round(m["cz"], 4)], "scale": round(s, 5)},
        "head": {k: round(v, 4) if isinstance(v, float) else v for k, v in m.items()},
        "hide": {"rule": "drop body triangles whose 3 vertices have Head weight >= 0.5 of their total weight, "
                         "bind-pose y > neck_y_m, and bind-pose y > y_above_m (runs_above = that set); "
                         "also drop runs_poke (hair/beard poking out through the shell)",
                 "head_weight_min": 0.5, "neck_y_m": round(H["neck_y"], 4),
                 "y_above_m": round(yh, 4), "y_above_crown_offset_m": round(yh - m["crown_y"], 4),
                 "triangles_above": len(above), "runs_above": runs_of(above),
                 "triangles_poke": len(poke_t), "runs_poke": runs_of(poke_t),
                 "body_vertices": H["n_verts"], "body_triangles": len(H["tris"])},
        "poke": st, "visible_pokers": pk,
    }


def cmd_fit(args):
    proof = "--proof" in args
    slugs = [a for a in args if not a.startswith("--")] or list(BODY_HELMET)
    fits = {}
    for slug in slugs:
        name = "murmillo" if proof else BODY_HELMET[slug]
        f = fit_one(slug, name, proof)
        fits[slug] = f
        log(slug, json.dumps({k: f.get(k) for k in ("helmet", "status", "world_bind", "poke", "visible_pokers")}))
        log(slug, "head", json.dumps(f["head"]), "hide", json.dumps({k: v for k, v in (f.get("hide") or {}).items() if not k.startswith("runs")}))
    merge_manifest({"proof_fits_murmillo" if proof else "fits": fits})
    merge_manifest({"variants": VARIANTS})


def blender_main(args):
    if not args:
        print(__doc__)
        return 1
    cmd, rest = args[0], args[1:]
    if cmd == "look":
        cmd_look(rest)
    elif cmd == "build":
        cmd_build(rest)
    elif cmd == "fit":
        cmd_fit(rest)
    else:
        print(__doc__)
        return 1
    return 0
# ---- BLENDER-STAGES-END ----


# ================================================================================================
# Bench shots (system Python, drives the rig's own Chrome over CDP; needs websocket-client)
#   node tools/rig/launch.mjs helmets --port=9666 --size=1280x800 --force_high_performance_gpu
#   python tools/cast/build_helmets.py shots [slug ...] [--port=9666] [--proof] [--force]
#   python tools/cast/build_helmets.py sheet
#   node tools/rig/close.mjs --port=9666
# ================================================================================================
BENCH = "http://localhost:8788/games/colosseum/tools/cast/viewer.html"
CLASS = {"murmillo": "sword_shield", "secutor": "sword_shield", "provocator": "sword_shield", "thraex": "curved_shield",
         "hoplomachus": "spear_shield", "eques": "spear_shield", "crupellarius": "onehand_heavy", "scissor": "arm_blade"}


class CDP:
    def __init__(self, port):
        import urllib.request
        import websocket
        lst = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=10).read())
        t = next(x for x in lst if x["type"] == "page")
        self.ws = websocket.create_connection(t["webSocketDebuggerUrl"], timeout=120, suppress_origin=True)
        self.n = 0

    def send(self, method, params=None):
        self.n += 1
        my = self.n
        self.ws.send(json.dumps({"id": my, "method": method, "params": params or {}}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == my:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m.get("result", {})

    def eval(self, js):
        r = self.send("Runtime.evaluate", {"expression": js, "awaitPromise": True, "returnByValue": True})
        if r.get("exceptionDetails"):
            d = r["exceptionDetails"]
            raise RuntimeError((d.get("exception") or {}).get("description") or d.get("text"))
        return r["result"].get("value")

    def shot(self, path, w=768, h=480):
        import base64
        r = self.send("Page.captureScreenshot", {"format": "jpeg", "quality": 84,
                                                  "clip": {"x": 0, "y": 0, "width": 1280, "height": 800, "scale": w / 1280}})
        Path(path).write_bytes(base64.b64decode(r["data"]))


def open_bench(c, q):
    c.send("Page.enable")
    c.send("Runtime.enable")
    c.send("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False})
    c.send("Page.navigate", {"url": BENCH + "?clean=1&pause=1&env=1" + q})
    for _ in range(160):
        time.sleep(0.25)
        try:
            if c.eval("window.__CAST__ ? window.__CAST__.ready.then(() => true) : false"):
                return
        except Exception:
            pass
    raise RuntimeError("bench did not become ready")


def shots(slugs, port, proof, force):
    QC.mkdir(parents=True, exist_ok=True)
    proofj = read_json(HERE / "proof.json", {"bodies": {}})
    bench = {}
    c = CDP(port)
    for slug in slugs:
        name = "murmillo" if proof else SHOT_HELMET.get(slug, BODY_HELMET[slug])
        if not (OUT / f"{VARIANTS.get(name, {}).get('base', name)}.glb").exists():
            log(slug, f"helmet {name} not built -- skipped")
            continue
        tag = f"helmet_{name}" if not proof or slug == "murmillo" else f"helmet_proof_{name}_on_{slug}"
        open_bench(c, f"&body={slug}&helmet={name}" + ("&helmetProof=1" if proof else ""))
        hi = c.eval("__CAST__.helmetInfo()")
        errs = c.eval("__CAST__.errors.slice()")
        lift = (proofj["bodies"].get(slug) or {}).get("ground_fit_lift_m", 0)
        c.eval(f"__CAST__.setLift({lift})")
        bc = c.eval(f"__CAST__.S.manifest.by_class[{json.dumps(CLASS[slug])}]")
        idle = bc["guard_idle"][0]
        atk_key = next(k for k in bc if k.startswith("attack"))
        atk = bc[atk_key][0]
        death = (bc.get("death_back") or bc.get("death_fwd"))[0]
        pclips = {x["clip"]: x for x in (proofj["bodies"].get(slug) or {}).get("clips", [])}
        t_atk = ((pclips.get(atk) or {}).get("attack") or {}).get("cone_t") or c.eval(f"__CAST__.S.manifest.clips[{json.dumps(atk)}].strike.strike_t")
        t_death = c.eval(f"__CAST__.S.manifest.clips[{json.dumps(death)}].seconds")
        rec = {"helmet": name, "info": hi, "page_errors": errs, "lift_m": lift, "clips": {"guard": idle, "attack": [atk, t_atk], "death": [death, t_death]}, "probe": {}}

        def pose(clip, t, cam, gear=True, rm=None):
            rmv = "true" if (cam == "fight" if rm is None else rm) else "false"
            return (f"(async () => {{ await __CAST__.play({json.dumps(clip)}, {{ fade: 0 }}); __CAST__.pause(true); "
                    f"__CAST__.rootMotion({rmv}); __CAST__.setTime({t}); __CAST__.show({{ weapon: {str(gear).lower()}, shield: {str(gear).lower()} }}); "
                    f"__CAST__.cam({json.dumps(cam)}); __CAST__.render(); return __CAST__.helmetProbe(); }})()")
        for suffix, js in (("front", pose(idle, 0.8, "helmFront", False)), ("34", pose(idle, 0.8, "helm34", False)),
                           ("guard", pose(idle, 0.8, "fight")), ("strike", pose(atk, t_atk, "fight")),
                           ("death", pose(death, t_death, "fight")), ("death_close", pose(death, t_death, "wide")),
                           ("death_head", pose(death, t_death, "helmLeft", True, False))):
            f = QC / f"{tag}_{suffix}.jpg"
            rec["probe"][suffix] = c.eval(js)
            if f.exists() and not force:
                continue
            time.sleep(0.35)
            c.shot(f)
            log("wrote", f.name)
        # helmet travel over the attack and the death: offset from the head bone must stay constant
        rec["swim"] = c.eval(f"""(async () => {{
            const out = {{}};
            for (const [clip, dur] of [[{json.dumps(atk)}, null], [{json.dumps(death)}, null], [{json.dumps(idle)}, null]]) {{
              await __CAST__.play(clip, {{ fade: 0 }}); __CAST__.pause(true); __CAST__.rootMotion(false);
              const T = __CAST__.S.rec.seconds, H = __CAST__.S.bones.get("mixamorigHead");
              const m = __CAST__.S.body.getObjectByName("helmet_mount");
              let dmax = 0, d0 = null, lo = Infinity, smax = 0, lmax = 0;
              const inv = new __CAST__.THREE.Matrix4(), rel = new __CAST__.THREE.Matrix4();
              for (let k = 0; k <= 60; k++) {{
                __CAST__.setTime(T * k / 60); __CAST__.S.body.updateMatrixWorld(true);
                rel.copy(inv.copy(H.matrixWorld).invert()).multiply(m.matrixWorld);
                const p = new __CAST__.THREE.Vector3().setFromMatrixPosition(rel);
                if (!d0) d0 = p.clone(); dmax = Math.max(dmax, p.distanceTo(d0));
                const pr = __CAST__.helmetProbe(); lo = Math.min(lo, pr.helmet_min_y); smax = Math.max(smax, Math.abs(pr.settle_deg)); lmax = Math.max(lmax, pr.settle_lift_m);
              }}
              out[clip] = {{ offset_drift_m: +dmax.toExponential(2), helmet_min_y_over_clip_m: +lo.toFixed(3), max_settle_deg: smax, max_settle_lift_m: lmax }};
            }}
            return out; }})()""")
        bench[slug] = rec
        log(slug, json.dumps({"hide": (hi or {}).get("hide"), "swim": rec["swim"], "errors": errs}))
    m = read_json(MANIFEST, {})
    m.setdefault("bench_proof" if proof else "bench", {}).update(bench)
    write_json(MANIFEST, m)


def sheet():
    from PIL import Image, ImageDraw, ImageFont
    font = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 13)
    cells = []
    made = {k: v.get("made_with", "meshy" if k != "murmillo" else "galea rebuild") for k, v in read_json(MANIFEST, {}).get("helmets", {}).items()}
    for slug in ["murmillo", "secutor", "thraex", "hoplomachus", "provocator", "eques", "crupellarius", "scissor"]:
        name = SHOT_HELMET.get(slug, BODY_HELMET[slug])
        own = QC / f"helmet_{name}_guard.jpg"
        prf = QC / f"helmet_proof_murmillo_on_{slug}_guard.jpg"
        if own.exists():
            base = VARIANTS.get(name, {}).get("base", name)
            cells.append((own, f"{slug}: own ({made.get(base, '?').replace('blender-procedural', 'modelled').replace('blender-rebuild of the galea', 'galea rebuild')}{', tint' if base != name else ''})"))
        elif prf.exists():
            cells.append((prf, f"{slug}: galea (fit proof)"))
        else:
            cells.append((None, f"{slug}: no helmet"))
    cw, ch, cols = 180, 300, len(cells)          # one row: every fighter side by side at the fight camera
    rows = math.ceil(len(cells) / cols)
    sh = Image.new("RGB", (cols * cw, rows * (ch + 18)), (24, 22, 20))
    dr = ImageDraw.Draw(sh)
    for i, (f, label) in enumerate(cells):
        x, y = (i % cols) * cw, (i // cols) * (ch + 18)
        if f:
            im = Image.open(f)
            W, H = im.size                      # 768 x 480 fight view: the fighter stands around (0.5 W, 0.53 H)
            bh = 0.55 * H
            bw = bh * cw / ch
            box = (int(W * 0.5 - bw / 2), int(0.53 * H - bh / 2), int(W * 0.5 + bw / 2), int(0.53 * H + bh / 2))
            sh.paste(im.crop(box).resize((cw, ch)), (x, y + 18))
        dr.text((x + 4, y + 2), label, fill=(240, 230, 210), font=font)
    out = QC / "_sheet_helmets.jpg"
    sh.save(out, quality=86)
    log("wrote", out)


def main(argv):
    if IN_BLENDER:
        args = argv[argv.index("--") + 1:] if "--" in argv else []
        return blender_main(args)
    args = argv[1:]
    if not args or args[0] == "status":
        status()
        return 0
    if args[0] == "shots":
        port = int(next((a.split("=")[1] for a in args if a.startswith("--port=")), 9666))
        proof = "--proof" in args
        slugs = [a for a in args[1:] if not a.startswith("--")] or list(BODY_HELMET)
        shots(slugs, port, proof, "--force" in args)
        return 0
    if args[0] == "sheet":
        sheet()
        return 0
    if args[0] == "meshy":
        names = [a for a in args[1:] if not a.startswith("--")] or [n for n in MESHY_ORDER if HELMETS[n]["source"] == "meshy"]
        stage = next((a.split("=")[1] for a in args if a.startswith("--stage=")), "all")
        return meshy(names, stage, "--dry-run" in args)
    if args[0] == "reject":
        reject_preview(args[1], " ".join(args[2:]) or "shape")
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    rc = main(sys.argv)
    if IN_BLENDER:
        sys.stdout.flush()
        os._exit(rc or 0)
    sys.exit(rc)
