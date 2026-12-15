"""Beasts and the warhorse (lane "beasts"): leopard, tiger (optimised), lion, warhorse, aurochs.

Sources are the committed files at git HEAD (assets/beasts/{panther,tiger,bison}.glb,
assets/mounts/warhorse.glb), extracted to _work/beasts/src/ by `python build_beasts.py src`.
Their skeleton, skin (inverse bind matrices) and animations are kept BYTE-FOR-BYTE in meaning: the
output GLB is assembled from the source glTF JSON (nodes, skin, animations) with a new mesh primitive
(Draco), a new lit material and a new WebP base colour. Blender is used only for geometry: UV unwrap,
added parts (mane, tuft, tack, horn tips) and their skin weights, the AO bake, and QC renders.

Two runtimes, one file (like build_helmets.py):

  Blender 5.1 headless (geometry, AO, renders):
    blender -b --python tools/cast/build_beasts.py -- prep <species>        -> _work/beasts/<species>_geo.npz, _ao.png
    blender -b --python tools/cast/build_beasts.py -- look <species> [clip:frac ...]   -> qc/beast_<species>_*.jpg
    blender -b --python tools/cast/build_beasts.py -- lookfile <glb> <out.png> <clip> <frac>

  System Python (paint, assemble, check, bench):
    python tools/cast/build_beasts.py src                 extract sources from git HEAD
    python tools/cast/build_beasts.py paint <species>     -> _work/beasts/<species>_base.png
    python tools/cast/build_beasts.py assemble <species>  -> assets/.../<file>.glb + beasts.json entry
    python tools/cast/build_beasts.py check [species ...] gate + pose comparison + sizes -> beasts.json
    python tools/cast/build_beasts.py all [species ...]   prep -> paint -> assemble -> check -> look
    python tools/cast/build_beasts.py shots [species ...] [--port=9777]   bench screenshots (rig Chrome)

Species: leopard (from panther), tiger (tiger_opt), lion (from tiger), warhorse (warhorse_tex),
aurochs (from bison). See tools/cast/progress_beasts.md and README.md "Beasts".
"""
import json
import math
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent                  # tools/cast
GAME = HERE.parent.parent                               # games/colosseum
REPO = GAME.parent.parent                               # forgeflow-games
WORK = HERE / "_work" / "beasts"
SRC = WORK / "src"
QC = HERE / "qc"
MANIFEST = GAME / "assets" / "beasts" / "beasts.json"
BLENDER = r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"
sys.path.insert(0, str(HERE))

TEX = 1024

# ------------------------------------------------------------------------------------------------
# Species table. `clips`: the logical names the runtime asks for (bout.js BEAST_CLIPS / the mounted
# clipMap) -> the clip name in THIS file. `honest`: whether that clip really is what the name says.
# `length_m`: bout.js BEAST_LENGTH (body length the Actor scales to); the horse uses 2.35.
# ------------------------------------------------------------------------------------------------
SPECIES = {
    "leopard": {
        "src": "panther", "out": "assets/beasts/leopard.glb", "length_m": 1.8,
        "bouts": ["t3 The Hunt Begins (tiro, morning)"], "roster_id": "panther",
        "credit": "Leopard: derived from \"Panther - blue - animated\" by nolanfa (Sketchfab, CC-BY 4.0): mesh, "
                  "skeleton and animations kept; texture repainted and material changed in-house (tools/cast/build_beasts.py).",
    },
    "tiger": {
        "src": "tiger", "out": "assets/beasts/tiger_opt.glb", "length_m": 2.05,
        "bouts": ["g2 Striped Death (gregarius)"], "roster_id": "tiger",
        "credit": "Tiger by Blender Artist (moizmuhammad373) (Sketchfab, CC-BY 4.0): re-exported opaque and lit, "
                  "animation keys reduced in-house (tools/cast/build_beasts.py).",
    },
    "lion": {
        "src": "tiger", "out": "assets/beasts/lion.glb", "length_m": 2.2,
        "bouts": ["v3 Numidian Lion (veteranus)"], "roster_id": "lion",
        "credit": "Lion: derived from \"Tiger\" by Blender Artist (moizmuhammad373) (Sketchfab, CC-BY 4.0): skeleton, "
                  "skin and animations kept; coat repainted, mane and tail tuft modelled in-house (tools/cast/build_beasts.py).",
    },
    "warhorse": {
        "src": "warhorse", "out": "assets/mounts/warhorse_tex.glb", "length_m": 2.35,
        "bouts": ["every joust (eques tilt) bout: the mount"], "roster_id": None,
        "credit": "Warhorse: Horse from Quaternius' animated animal pack (CC0); UV layout, painted coat and Roman tack "
                  "(saddle, saddle cloth, breast strap, bridle, reins) made in-house (tools/cast/build_beasts.py).",
    },
    "aurochs": {
        "src": "bison", "out": "assets/beasts/aurochs.glb", "length_m": 2.7,
        "bouts": ["c2 The Aurochs (champion)"], "roster_id": "bison",
        "credit": "Aurochs: Cow from Quaternius' animated animal pack (CC0, same pack as the horse); UV layout and "
                  "painted coat made in-house (tools/cast/build_beasts.py).",
    },
}


# Clip maps: the logical names the runtime asks for -> the clip in each file, and whether that clip is
# honest (verdict from the clip strips, tools/cast/qc/beast_<name>_strips.jpg).
CLIP_MAP = {
    "leopard": {"idle": "stand_idle", "walk": "walk stealthy", "run": "run", "attack": "jump regular", "hit": "flinch", "death": "death_side"},
    "tiger": {"idle": "stand_idle", "walk": "Walk", "run": "Run", "attack": "Attack", "hit": "flinch", "death": "death_side"},
    "lion": {"idle": "stand_idle", "walk": "Walk", "run": "Run", "attack": "Attack", "hit": "flinch", "death": "death_side"},
    "warhorse": {"idle": "Idle", "walk": "Walk", "run": "Gallop", "hit": "Idle_HitReact_Left", "death": "Death"},
    "aurochs": {"idle": "Idle", "walk": "Walk", "run": "Gallop", "attack": "Attack_Headbutt", "hit": "Idle_HitReact_Left", "death": "Death"},
}
_AUTH = {"idle": "AUTHORED here (stand_idle: the standing first frame of a source clip + breathing, tail sway, head turn)",
         "hit": "AUTHORED here (flinch, 0.42 s)", "death": "AUTHORED here (death_side: stagger, roll onto the side, 1.6 s, ends lying)"}
CLIP_NOTES = {
    "leopard": dict(_AUTH, walk="honest (stalking walk; 'walk regular' is the upright walk)", run="honest",
                    attack="honest stand-in: a pounce from the crouch ('jump regular')",
                    source_clips="source 'idle' is a low crouch (reads as lying down); source has no hit and no death "
                                 "('sits' sits down and stands up again) -- the old map (idle/idle/sits) was wrong for hit and death"),
    "tiger": dict(_AUTH, walk="honest", run="honest", attack="honest (leap + swipe, 4 s)",
                  source_clips="source 'Idle_Lie Prone' lies down for 10 s, 'Howl' is a roar not a flinch, 'Eat' is an "
                               "eating loop not a death -- the old map (Idle_Lie Prone/Howl/Eat) was wrong for idle, hit and death"),
    "warhorse": {k: "honest" for k in ("idle", "walk", "run", "hit", "death")},
    "aurochs": {k: "honest" for k in ("idle", "walk", "run", "attack", "hit", "death")},
}
CLIP_NOTES["lion"] = CLIP_NOTES["tiger"]


def log(*a):
    print("[beasts]", *a, flush=True)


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


def merge_manifest(species, rec):
    m = read_json(MANIFEST, {})
    m.setdefault("species", {}).setdefault(species, {}).update(rec)
    write_json(MANIFEST, m)
    return m


# ================================================================================================
# Blender stages
# ================================================================================================
try:
    import bpy                      # noqa: F401
    import bmesh                    # noqa: F401
    from mathutils import Matrix, Vector, Quaternion, Euler
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

# ---- BLENDER-STAGES-BEGIN ----


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 60


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    new = [o for o in bpy.data.objects if o not in before]
    for o in list(new):
        if o.name.startswith("Icosphere"):          # the importer's bone-shape helper
            bpy.data.objects.remove(o)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh = next(o for o in bpy.data.objects if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers))
    return arm, mesh


def set_action(arm, name):
    """Put one imported clip on the armature (Blender 5 slotted actions), clear NLA."""
    ad = arm.animation_data or arm.animation_data_create()
    for tr in list(ad.nla_tracks):
        ad.nla_tracks.remove(tr)
    act = bpy.data.actions.get(name)
    if act is None:
        cand = [a for a in bpy.data.actions if a.name.split("_")[0] == name or a.name.startswith(name)]
        act = cand[0] if cand else None
    if act is None:
        raise KeyError(f"no action {name}: {[a.name for a in bpy.data.actions]}")
    ad.action = act
    try:
        if act.slots and ad.action_slot is None:
            ad.action_slot = act.slots[0]
    except AttributeError:
        pass
    return act


def pose_at(arm, clip, frac):
    sc = bpy.context.scene
    if clip in (None, "", "rest"):
        ad = arm.animation_data
        if ad:
            ad.action = None
            for tr in list(ad.nla_tracks):
                ad.nla_tracks.remove(tr)
        for pb in arm.pose.bones:
            pb.matrix_basis = Matrix.Identity(4)
        sc.frame_set(0)
        return 0
    act = set_action(arm, clip)
    f0, f1 = act.frame_range
    f = f0 + (f1 - f0) * frac
    sc.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
    return f


def evaluated_world_verts(ob):
    import numpy as np
    dg = bpy.context.evaluated_depsgraph_get()
    eo = ob.evaluated_get(dg)
    me = eo.to_mesh()
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    M = np.array(eo.matrix_world)
    co = co @ M[:3, :3].T + M[:3, 3]
    eo.to_mesh_clear()
    return co


def set_engine(sc, want):
    for n in want:
        try:
            sc.render.engine = n
            return n
        except TypeError:
            pass
    raise RuntimeError(f"no engine in {want}")


def look_rig(size_x, size_y, ground_z=0.0, extent=10.0):
    sc = bpy.context.scene
    set_engine(sc, ["BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"])
    sc.render.resolution_x, sc.render.resolution_y = size_x, size_y
    sc.render.film_transparent = False
    vt = [i.identifier for i in sc.view_settings.bl_rna.properties["view_transform"].enum_items]
    sc.view_settings.view_transform = "AgX" if "AgX" in vt else "Filmic"
    try:
        sc.eevee.use_shadows = True
    except AttributeError:
        pass
    w = bpy.data.worlds.new("look")
    sc.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.42, 0.50, 0.58, 1)
    bg.inputs[1].default_value = 0.8
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.5
    sun.data.angle = math.radians(0.8)
    sun.rotation_euler = (math.radians(40), 0, math.radians(-35))       # hard afternoon sun, front-left
    sc.collection.objects.link(sun)
    # sand ground (receives the shadow, gives the scale)
    me = bpy.data.meshes.new("ground")
    s = extent
    me.from_pydata([(-s, -s, ground_z), (s, -s, ground_z), (s, s, ground_z), (-s, s, ground_z)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("ground", me)
    sc.collection.objects.link(g)
    mat = bpy.data.materials.new("sand")
    mat.use_nodes = True
    b = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.62, 0.48, 0.30, 1)
    b.inputs["Roughness"].default_value = 0.95
    me.materials.append(mat)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam, g


def aim(cam, eye, target):
    cam.location = eye
    d = (target - eye).normalized()
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def render_cells(ob, views, out, cell=(512, 384), cols=3, labels=None):
    """views: list of (clip, frac, azimuth_deg, elev_deg). Azimuth 0 = the animal's left side, 90 = in front."""
    import numpy as np
    sc = bpy.context.scene
    cam, ground = look_rig(*cell)
    cam.data.lens = 45
    rows = math.ceil(len(views) / cols)
    W, H = cell
    sheet = np.zeros((rows * H, cols * W, 4), np.float32)
    tmp = WORK / "_cell.png"
    arm = ob.parent if ob.parent and ob.parent.type == "ARMATURE" else next(o for o in bpy.data.objects if o.type == "ARMATURE")
    fw = forward_axis(arm)
    for i, (clip, frac, az, el) in enumerate(views):
        pose_at(arm, clip, frac)
        bpy.context.view_layer.update()
        co = evaluated_world_verts(ob)
        mn, mx = co.min(0), co.max(0)
        ground.location = (float(mn[0] + mx[0]) / 2, float(mn[1] + mx[1]) / 2, float(mn[2]))
        c = Vector(((mn + mx) / 2).tolist())
        r = float(np.linalg.norm(mx - mn)) / 2
        a, e = math.radians(az), math.radians(el)
        side = Vector((-fw.y, fw.x, 0))                 # the animal's left
        d = (side * math.cos(a) + fw * math.sin(a)) * math.cos(e) + Vector((0, 0, math.sin(e)))
        aim(cam, c + d * r * 2.35, c)
        sc.render.filepath = str(tmp)
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(str(tmp))
        px = np.array(img.pixels[:], np.float32).reshape(H, W, 4)
        bpy.data.images.remove(img)
        rr, cc = i // cols, i % cols
        sheet[(rows - 1 - rr) * H:(rows - rr) * H, cc * W:(cc + 1) * W] = px
    im = bpy.data.images.new("sheet", cols * W, rows * H, alpha=True)
    im.pixels[:] = sheet.ravel()
    png = Path(str(out).rsplit(".", 1)[0] + ".png")
    im.filepath_raw = str(png.resolve())
    im.file_format = "PNG"
    im.save()
    log("wrote", png)
    return png


HEAD_BONE = {"panther": "head_panthArma", "tiger": "Bip01 Head_06", "warhorse": "Head", "bison": "Head"}
TAIL_BONE = {"panther": "tail1_panthArma", "tiger": "Bip01 Tail_041", "warhorse": "Tail1", "bison": "Tail1"}


def find_bone(arm, names):
    for n in names:
        if n in arm.pose.bones:
            return arm.pose.bones[n]
    for pb in arm.pose.bones:
        if any(n.lower() in pb.name.lower() for n in names):
            return pb
    return None


def forward_axis(arm):
    """Unit vector (Blender world, horizontal) from the tail root toward the head, in the CURRENT pose."""
    bpy.context.view_layer.update()
    head = find_bone(arm, list(HEAD_BONE.values()) + ["head"])
    tail = find_bone(arm, list(TAIL_BONE.values()) + ["tail"])
    d = (arm.matrix_world @ head.head) - (arm.matrix_world @ tail.head)
    d.z = 0
    return d.normalized()


# ------------------------------------------------------------------------------------------ geometry
def bvh_of(ob, evaluated=False):
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    if evaluated:
        eo = ob.evaluated_get(dg)
        me = eo.to_mesh()
        verts = [ob.matrix_world @ v.co for v in me.vertices]
        polys = [tuple(p.vertices) for p in me.polygons]
        eo.to_mesh_clear()
    else:
        verts = [ob.matrix_world @ v.co for v in ob.data.vertices]
        polys = [tuple(p.vertices) for p in ob.data.polygons]
    return BVHTree.FromPolygons(verts, polys), verts, polys


def mesh_from(name, verts, faces, region=None, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    if region is not None:
        at = me.attributes.new("region", "INT", "FACE")
        at.data.foreach_set("value", [int(region)] * len(me.polygons))
    return ob


def sweep_tube(path, radius, nsec=6, cap=True, twist=0.0, up=None, flat=1.0, taper=None):
    """A tube along `path` (list of Vector). Section: ellipse radius x radius*flat (flat < 1 = strap)."""
    up = up or Vector((0, 0, 1))
    verts, faces = [], []
    n = len(path)
    prev_side = None
    for i, p in enumerate(path):
        t = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        side = t.cross(up)
        if side.length < 1e-6:
            side = t.cross(Vector((1, 0, 0)))
        side.normalize()
        if prev_side is not None and side.dot(prev_side) < 0:
            side = -side
        prev_side = side
        nrm = side.cross(t).normalized()
        r = radius * (taper(i / (n - 1)) if taper else 1.0)
        for k in range(nsec):
            a = 2 * math.pi * k / nsec + twist
            verts.append(p + side * math.cos(a) * r + nrm * math.sin(a) * r * flat)
    for i in range(n - 1):
        for k in range(nsec):
            a, b = i * nsec + k, i * nsec + (k + 1) % nsec
            faces.append((a, b, b + nsec, a + nsec))
    if cap:
        faces.append(tuple(reversed(range(nsec))))
        faces.append(tuple((n - 1) * nsec + k for k in range(nsec)))
    return verts, faces


def strap_on_surface(bvh, pts, out_dirs, width, thick, lift=0.004, nsec=None, reach=2.0):
    """A leather strap (rounded-rectangle section) lying on the body: pts are guide points near the
    surface, out_dirs the outward directions used to find the surface (ray from outside inward).
    Returns verts, faces."""
    surf, nrms = [], []
    for p, d in zip(pts, out_dirs):
        d = d.normalized()
        hit = bvh.ray_cast(p + d * reach, -d, reach * 2.0)
        if hit[0] is None:
            loc, n2 = p, d
        else:
            loc, n2 = hit[0], hit[1]
            if n2.dot(d) < 0:
                n2 = -n2
        surf.append(loc)
        nrms.append(n2.normalized())
    # rounded-rectangle section in (across, out) coordinates
    hw, ht = width / 2, thick / 2
    sec = [(-hw, -ht * 0.6), (-hw * 0.92, ht), (hw * 0.92, ht), (hw, -ht * 0.6), (hw * 0.9, -ht), (-hw * 0.9, -ht)]
    verts, faces = [], []
    n = len(surf)
    for i in range(n):
        t = (surf[min(i + 1, n - 1)] - surf[max(i - 1, 0)]).normalized()
        nrm = (nrms[i] - t * nrms[i].dot(t)).normalized()
        across = t.cross(nrm).normalized()
        c = surf[i] + nrm * (lift + ht)
        for (x, y) in sec:
            verts.append(c + across * x + nrm * y)
    m = len(sec)
    for i in range(n - 1):
        for k in range(m):
            a, b = i * m + k, i * m + (k + 1) % m
            faces.append((a, b, b + m, a + m))
    faces.append(tuple(reversed(range(m))))
    faces.append(tuple((n - 1) * m + k for k in range(m)))
    return verts, faces, surf, nrms


def stud(center, normal, r, h, n=6):
    """Low dome rivet / stud."""
    normal = normal.normalized()
    a = normal.orthogonal().normalized()
    b = normal.cross(a)
    verts = [center + normal * h]
    for k in range(n):
        ang = 2 * math.pi * k / n
        verts.append(center + (a * math.cos(ang) + b * math.sin(ang)) * r + normal * h * 0.35)
    for k in range(n):
        ang = 2 * math.pi * (k + 0.5) / n
        verts.append(center + (a * math.cos(ang) + b * math.sin(ang)) * r * 1.08 - normal * h * 0.2)
    faces = [(0, 1 + k, 1 + (k + 1) % n) for k in range(n)]
    for k in range(n):
        faces.append((1 + k, 1 + n + k, 1 + (k + 1) % n))
        faces.append((1 + (k + 1) % n, 1 + n + k, 1 + n + (k + 1) % n))
    return verts, faces


def disc(center, normal, r, h, n=10):
    """Phalera: a domed bronze disc with a raised rim."""
    normal = normal.normalized()
    a = normal.orthogonal().normalized()
    b = normal.cross(a)
    verts = [center + normal * h * 1.6]
    rings = [(0.45, 1.15), (0.8, 0.8), (1.0, 1.0), (1.04, 0.2)]
    for rr, hh in rings:
        for k in range(n):
            ang = 2 * math.pi * k / n
            verts.append(center + (a * math.cos(ang) + b * math.sin(ang)) * r * rr + normal * h * hh)
    faces = [(0, 1 + k, 1 + (k + 1) % n) for k in range(n)]
    for ri in range(len(rings) - 1):
        o0, o1 = 1 + ri * n, 1 + (ri + 1) * n
        for k in range(n):
            faces.append((o0 + k, o1 + k, o1 + (k + 1) % n, o0 + (k + 1) % n))
    return verts, faces


def combine(parts):
    """parts: list of (verts, faces, region) -> one verts/faces/regions triple."""
    V, F, R = [], [], []
    for verts, faces, reg in parts:
        o = len(V)
        V += list(verts)
        F += [tuple(i + o for i in f) for f in faces]
        R += [reg] * len(faces)
    return V, F, R


def add_part_object(name, V, F, R):
    ob = mesh_from(name, V, F)
    at = ob.data.attributes.new("region", "INT", "FACE")
    at.data.foreach_set("value", [int(r) for r in R])
    return ob


def weights_from_surface(body, ob, mode="vertex", anchors=None, bone_override=None):
    """Give `ob` vertex groups copied from the nearest point on `body` (barycentric blend of that face's
    vertex weights). mode "vertex": per vertex. With `anchors` (list per vertex of a world point), the
    weight is taken at the anchor instead (rigid parts: every vertex of a lock uses its root).
    bone_override: {vertex_index: {group: w}} for explicit weights."""
    from mathutils.interpolate import poly_3d_calc
    bvh, bverts, bpolys = bvh_of(body)
    names = [g.name for g in body.vertex_groups]
    vw = [dict() for _ in body.data.vertices]
    for v in body.data.vertices:
        for g in v.groups:
            if g.weight > 1e-4:
                vw[v.index][names[g.group]] = g.weight
    for nm in names:
        if nm not in ob.vertex_groups:
            ob.vertex_groups.new(name=nm)
    Mw = ob.matrix_world
    for v in ob.data.vertices:
        if bone_override and v.index in bone_override:
            w = bone_override[v.index]
        else:
            p = anchors[v.index] if anchors is not None else Mw @ v.co
            loc, nrm, fi, dist = bvh.find_nearest(p)
            poly = bpolys[fi]
            ws = poly_3d_calc([bverts[i] for i in poly], loc)
            w = {}
            for i, k in zip(poly, ws):
                for g, x in vw[i].items():
                    w[g] = w.get(g, 0.0) + x * k
        tot = sum(w.values()) or 1.0
        top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        tt = sum(x for _, x in top) or 1.0
        for g, x in top:
            if x / tt > 0.01:
                ob.vertex_groups[g].add([v.index], x / tt, "REPLACE")


def join_into(target, objs):
    for o in objs:                       # added geometry has no source vertex (join would default it to 0)
        at = o.data.attributes.get("src_index") or o.data.attributes.new("src_index", "INT", "POINT")
        at.data.foreach_set("value", [-1] * len(o.data.vertices))
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
    return target


# ------------------------------------------------------------------------------------------ prep
def mark_original(mesh):
    """Store each vertex's source index (the glTF importer keeps glTF vertex order)."""
    at = mesh.data.attributes.get("src_index") or mesh.data.attributes.new("src_index", "INT", "POINT")
    at.data.foreach_set("value", list(range(len(mesh.data.vertices))))


def region_from_colour(mesh, clusters):
    """Per-face integer region from the source's flat vertex colours (nearest cluster)."""
    import numpy as np
    ca = mesh.data.color_attributes[0]
    col = np.array([d.color[:3] for d in ca.data])            # per corner (linear)
    cl = np.array(clusters)
    reg = []
    for p in mesh.data.polygons:
        c = col[list(p.loop_indices)].mean(0)
        reg.append(int(np.argmin(((cl - c) ** 2).sum(1))))
    at = mesh.data.attributes.get("region") or mesh.data.attributes.new("region", "INT", "FACE")
    at.data.foreach_set("value", reg)
    return reg


def select_only(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def smooth_mesh(mesh, angle=50):
    select_only(mesh)
    for p in mesh.data.polygons:
        p.use_smooth = True
    try:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
    except Exception:
        try:
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
        except Exception as e:
            log("auto smooth unavailable:", e)


def weld_and_quad(mesh, dist=1e-4):
    select_only(mesh)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=dist)
    bpy.ops.mesh.tris_convert_to_quads(face_threshold=math.radians(40), shape_threshold=math.radians(40))
    bpy.ops.object.mode_set(mode="OBJECT")


def apply_modifier(ob, mod):
    select_only(ob)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def subdivide_decimate(mesh, target_tris):
    sub = mesh.modifiers.new("sub", "SUBSURF")
    sub.levels = sub.render_levels = 1
    sub.uv_smooth = "PRESERVE_BOUNDARIES"
    # keep the armature modifier last
    select_only(mesh)
    while mesh.modifiers[0].name != "sub":
        bpy.ops.object.modifier_move_up(modifier="sub")
    apply_modifier(mesh, sub)
    t = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
    if t > target_tris:
        dec = mesh.modifiers.new("dec", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = target_tris / t
        dec.use_collapse_triangulate = True
        while mesh.modifiers[0].name != "dec":
            bpy.ops.object.modifier_move_up(modifier="dec")
        apply_modifier(mesh, dec)
    return sum(len(p.vertices) - 2 for p in mesh.data.polygons)


def triangulate(mesh):
    tri = mesh.modifiers.new("tri", "TRIANGULATE")
    tri.keep_custom_normals = True
    select_only(mesh)
    while mesh.modifiers[0].name != "tri":
        bpy.ops.object.modifier_move_up(modifier="tri")
    apply_modifier(mesh, tri)


def smart_uv(mesh, name="UVMap", margin=0.003, angle=60):
    me = mesh.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name=name)
    select_only(mesh)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_ao(mesh, uv_name, out_png, size=TEX, samples=64, distance=0.0):
    import addon_utils
    addon_utils.enable("cycles", default_set=True)
    sc = bpy.context.scene
    set_engine(sc, ["CYCLES"])
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.render.bake.margin = 16
    sc.render.bake.margin_type = "EXTEND"
    if distance:
        sc.world = sc.world or bpy.data.worlds.new("w")
        sc.world.light_settings.distance = distance
    img = bpy.data.images.new("ao", size, size, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    saved = list(mesh.data.materials)
    mesh.data.materials.clear()
    mat = bpy.data.materials.new("bake")
    mat.use_nodes = True
    nt = mat.node_tree
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = img
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = uv_name
    nt.links.new(uvn.outputs[0], tn.inputs[0])
    nt.nodes.active = tn
    mesh.data.materials.append(mat)
    mesh.data.uv_layers.active = mesh.data.uv_layers[uv_name]
    select_only(mesh)
    bpy.ops.object.bake(type="AO", margin=16)
    img.filepath_raw = str(Path(out_png).resolve())
    img.file_format = "PNG"
    img.save()
    mesh.data.materials.clear()
    for m in saved:
        mesh.data.materials.append(m)
    log("baked AO", out_png)


def dump_geo(mesh, arm, out_npz, uv_name, stand=None, co0=None):
    """Everything the paint / assemble stages need, as numpy arrays.
      co (V,3)         undeformed mesh-local positions (Blender object space of `mesh`)
      src_index (V,)   source glTF vertex index, -1 for new vertices
      corner_vert (L,) loop -> vertex; corner_uv (L,2); corner_nrm (L,3) (mesh local)
      tri_loops (T,3)  loop triangles; tri_region (T,) per-triangle region (-1 none)
      groups (G,) names; gw (V,G) dense weights
      stand_co (V,3)   world positions in a standing pose (for painting masks); fwd (3,) forward
      col (L,3)        source corner colours if any"""
    import numpy as np
    me = mesh.data
    me.calc_loop_triangles()
    V, L = len(me.vertices), len(me.loops)
    co = np.empty(V * 3, np.float32)
    me.vertices.foreach_get("co", co)
    cv = np.empty(L, np.int32)
    me.loops.foreach_get("vertex_index", cv)
    uv = np.empty(L * 2, np.float32)
    me.uv_layers[uv_name].data.foreach_get("uv", uv)
    nr = np.array([c.vector[:] for c in me.corner_normals], np.float32)
    tl = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("loops", tl)
    tp = np.empty(len(me.loop_triangles), np.int32)
    me.loop_triangles.foreach_get("polygon_index", tp)
    reg = np.full(len(me.polygons), -1, np.int32)
    if "region" in me.attributes:
        me.attributes["region"].data.foreach_get("value", reg)
    src = np.full(V, -1, np.int32)
    if "src_index" in me.attributes:
        me.attributes["src_index"].data.foreach_get("value", src)
    names = [g.name for g in mesh.vertex_groups]
    gw = np.zeros((V, len(names)), np.float32)
    for v in me.vertices:
        for g in v.groups:
            gw[v.index, g.group] = g.weight
    col = np.zeros((L, 3), np.float32)
    if len(me.color_attributes):
        ca = me.color_attributes[0]
        if ca.domain == "CORNER":
            col = np.array([d.color[:3] for d in ca.data], np.float32)
    clip, frac = stand if stand else (None, 0)
    pose_at(arm, clip, frac)
    bpy.context.view_layer.update()
    sco = evaluated_world_verts(mesh)
    fwd = np.array(forward_axis(arm)[:], np.float32)
    pose_at(arm, None, 0)
    mw = np.array(mesh.matrix_world, np.float32)
    extra = {"co0": co0} if co0 is not None else {}
    np.savez_compressed(out_npz, **extra, co=co.reshape(-1, 3), src_index=src, corner_vert=cv, corner_uv=uv.reshape(-1, 2),
                        corner_nrm=nr, tri_loops=tl.reshape(-1, 3), tri_region=reg[tp], groups=np.array(names),
                        gw=gw, stand_co=sco.astype(np.float32), fwd=fwd, col=col, mesh_world=mw)
    log(f"dumped {out_npz}: V {V} L {L} T {len(tp)} groups {len(names)}")


def cmd_lookfile(args):
    src, out, clip, frac = args[0], args[1], args[2], float(args[3])
    reset()
    arm, ob = import_glb(src)
    log("actions", [a.name for a in bpy.data.actions])
    views = [(clip, frac, 0, 8), (clip, frac, 45, 18), (clip, frac, 0, 70)]
    render_cells(ob, views, out)


def prep_leopard():
    """The panther's own mesh and UVs: nothing changes but the paint. AO from the rest pose."""
    reset()
    arm, mesh = import_glb(SRC / "panther.glb")
    mark_original(mesh)
    # smooth shading (fix-3, 2026-11-30): the source's flat corner normals lit every one of its ~1000
    # triangles as a facet ("visibly low-poly and faceted", critic). Same vertices, UVs and skin.
    for poly in mesh.data.polygons:
        poly.use_smooth = True
    if mesh.data.has_custom_normals:
        bpy.context.view_layer.objects.active = mesh
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bake_ao(mesh, "UVMap", WORK / "leopard_ao.png", samples=48)
    dump_geo(mesh, arm, WORK / "leopard_geo.npz", "UVMap", stand=("walk regular", 0.0))


HORSE_COLOURS = [(0.156, 0.07, 0.025), (0.032, 0.032, 0.032), (0.262, 0.117, 0.04), (0.117, 0.105, 0.087),
                 (0.089, 0.042, 0.017), (0.038, 0.027, 0.015), (0.007, 0.007, 0.007), (0.392, 0.392, 0.392)]
BISON_COLOURS = [(0.023, 0.023, 0.023), (0.328, 0.283, 0.141), (0.076, 0.078, 0.067), (0.138, 0.078, 0.026),
                 (0.007, 0.007, 0.007), (0.036, 0.026, 0.017), (0.799, 0.799, 0.799)]


def region_report(mesh, arm, clusters, stand):
    """Where each source colour sits on the standing animal (to name the regions)."""
    import numpy as np
    pose_at(arm, *stand)
    bpy.context.view_layer.update()
    S = evaluated_world_verts(mesh)
    f = np.array(forward_axis(arm)[:])
    reg = np.zeros(len(mesh.data.polygons), int)
    mesh.data.attributes["region"].data.foreach_get("value", reg)
    gmin = S[:, 2].min()
    for r in range(len(clusters)):
        vs = sorted({v for p in mesh.data.polygons if reg[p.index] == r for v in p.vertices})
        if not vs:
            continue
        P = S[vs]
        log(f"  colour {r} {clusters[r]}: {len(vs)} verts, along {(P @ f).min():.2f}..{(P @ f).max():.2f}, "
            f"height {P[:, 2].min() - gmin:.2f}..{P[:, 2].max() - gmin:.2f}")
    pose_at(arm, None, 0)


def low_poly_to_smooth(mesh, target_tris):
    """Quaternius bodies are flat-shaded triangle soups: weld, quad, one Catmull-Clark level, collapse back
    to the budget, smooth shading (auto-smooth keeps hooves / horn tips crisp)."""
    weld_and_quad(mesh)
    t = subdivide_decimate(mesh, target_tris)
    smooth_mesh(mesh, 48)
    return t


def prep_quaternius(species, src, clusters, target_tris, stand):
    import numpy as np
    reset()
    arm, mesh = import_glb(SRC / f"{src}.glb")
    co0 = np.array([v.co[:] for v in mesh.data.vertices], np.float32)
    region_from_colour(mesh, clusters)
    region_report(mesh, arm, clusters, stand)
    t = low_poly_to_smooth(mesh, target_tris)
    log(f"{species}: body {t} triangles after subdivide + collapse")
    at = mesh.data.attributes.get("src_index") or mesh.data.attributes.new("src_index", "INT", "POINT")
    at.data.foreach_set("value", [-1] * len(mesh.data.vertices))      # every vertex is rebuilt: none is a source vertex
    return arm, mesh, co0


def prep_warhorse():
    import numpy as np
    arm, mesh, co0 = prep_quaternius("warhorse", "warhorse", HORSE_COLOURS, 5150, ("Idle", 0.0))
    parts = build_tack(arm, mesh)
    join_into(mesh, parts)
    triangulate(mesh)
    t = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
    log(f"warhorse: {t} triangles with tack")
    smart_uv(mesh, margin=0.004, angle=62)
    bake_ao(mesh, "UVMap", WORK / "warhorse_ao.png", samples=48)
    dump_geo(mesh, arm, WORK / "warhorse_geo.npz", "UVMap", stand=("Idle", 0.0), co0=co0)
    render_cells(mesh, [("Idle", 0.0, 0, 6), ("Idle", 0.0, 50, 15), ("Idle", 0.0, 90, 25)], WORK / "warhorse_prep.png")


def prep_aurochs():
    import numpy as np
    arm, mesh, co0 = prep_quaternius("aurochs", "bison", BISON_COLOURS, 6600, ("Idle", 0.0))
    lengthen_horns(arm, mesh)
    triangulate(mesh)
    smart_uv(mesh, margin=0.004, angle=62)
    bake_ao(mesh, "UVMap", WORK / "aurochs_ao.png", samples=48)
    dump_geo(mesh, arm, WORK / "aurochs_geo.npz", "UVMap", stand=("Idle", 0.0), co0=co0)
    render_cells(mesh, [("Idle", 0.0, 0, 6), ("Idle", 0.0, 50, 15), ("Idle", 0.0, 90, 25)], WORK / "aurochs_prep.png")


def build_tack(arm, mesh):
    """Roman cavalry tack, modelled on the standing horse (Idle frame 0) and brought back to the bind pose by
    inverting the skin at every vertex: a red saddle cloth with a gold border, a padded four-horned saddle,
    girth, a breast strap with bronze phalerae and studs, a bridle (crown + cheek pieces, browband,
    noseband, bronze bit rings) and reins to the front horns. Regions: 10 saddle leather, 11 cloth,
    12 cloth border, 13 strap leather, 14 bronze."""
    import numpy as np
    from mathutils.bvhtree import BVHTree
    pose_at(arm, "Idle", 0.0)
    bpy.context.view_layer.update()
    S = evaluated_world_verts(mesh)
    sv = [Vector(x) for x in S.tolist()]
    polys = [tuple(p.vertices) for p in mesh.data.polygons]
    bvh = BVHTree.FromPolygons(sv, polys)
    vw = vertex_weights(mesh)
    SM = skin_mats(arm, mesh)
    X, Z = Vector((1, 0, 0)), Vector((0, 0, 1))
    fwd = forward_axis(arm)                                    # (0,-1,0) for this rig

    def surf_w(p):
        loc, n, fi, d = bvh.find_nearest(p)
        return weights_at(mesh, vw, fi, loc, sv, polys)

    def hit(c, d, lift=0.0):
        d = d.normalized()
        h = bvh.ray_cast(c + d * 4.0, -d, 8.0)
        if h[0] is None:
            return c, d
        n = h[1] if h[1].dot(d) > 0 else -h[1]
        return h[0] + n * lift, n

    def zc(y):
        t = bvh.ray_cast(Vector((0, y, 9)), -Z, 20)[0]
        b = bvh.ray_cast(Vector((0, y, -1)), Z, 20)[0]
        return (t.z + b.z) / 2, t.z, b.z

    parts = []                                                 # (world verts, faces, regions, weight dicts)

    def add(verts, faces, region, w):
        regs = region if isinstance(region, list) else [region] * len(faces)
        ws = w if isinstance(w, list) else [w] * len(verts)
        parts.append((list(verts), list(faces), regs, ws))

    # ---------------------------------------------------------------- saddle cloth (red, gold border)
    y0, y1 = -1.18, 0.55
    ys = [y0, y0 + 0.07] + list(np.linspace(y0 + 0.16, y1 - 0.16, 8)) + [y1 - 0.07, y1]
    tm = 78.0
    ths = [-tm, -tm + 7] + list(np.linspace(-tm + 16, tm - 16, 13)) + [tm - 7, tm]
    grid = []
    for y in ys:
        c0 = zc(y)[0]
        row = []
        for th in ths:
            a = math.radians(th)
            p, n = hit(Vector((0, y, c0)), Vector((math.sin(a), 0, math.cos(a))), 0.03)
            row.append(p)
        grid.append(row)
    V, F, R = [], [], []
    nth = len(ths)
    for row in grid:
        V += row
    for i in range(len(ys) - 1):
        for k in range(nth - 1):
            a = i * nth + k
            F.append((a, a + 1, a + 1 + nth, a + nth))
            border = i in (0, len(ys) - 2) or k in (0, nth - 2)
            R.append(12 if border else 11)
    # hem: the cloth's edge turns under (a thin return toward the body) so it never reads as paper
    o = len(V)
    edge = ([(i, 0) for i in range(len(ys))] + [(len(ys) - 1, k) for k in range(1, nth)]
            + [(i, nth - 1) for i in range(len(ys) - 2, -1, -1)] + [(0, k) for k in range(nth - 2, 0, -1)])
    for (i, k) in edge:
        p = grid[i][k]
        _, n = hit(Vector((0, ys[i], zc(ys[i])[0])), (p - Vector((0, ys[i], zc(ys[i])[0]))).normalized(), 0.0)
        V.append(p - n * 0.022)
    m = len(edge)
    for e in range(m):
        i, k = edge[e]
        i2, k2 = edge[(e + 1) % m]
        F.append((i * nth + k, i2 * nth + k2, o + (e + 1) % m, o + e))
        R.append(12)
    add(V, F, R, [surf_w(v) for v in V])

    # ---------------------------------------------------------------- saddle: padded seat + four horns
    yA, yB = -0.98, 0.28
    cs = Vector((0, (yA + yB) / 2, zc((yA + yB) / 2)[1]))
    w_saddle = surf_w(cs)
    sys_ = list(np.linspace(yA, yB, 10))
    sth = list(np.linspace(-54, 54, 13))
    V, F = [], []
    for i, y in enumerate(sys_):
        c0 = zc(y)[0]
        s = i / (len(sys_) - 1)
        for k, th in enumerate(sth):
            a = math.radians(th)
            edge_ = i in (0, len(sys_) - 1) or k in (0, len(sth) - 1)
            prof = (math.cos(a * 0.9) ** 1.6) * (0.75 + 0.55 * (2 * s - 1) ** 4)
            pad = 0.035 if edge_ else 0.05 + 0.13 * prof
            p, n = hit(Vector((0, y, c0)), Vector((math.sin(a), 0, math.cos(a))), 0.03 + pad)
            V.append(p)
    ns = len(sth)
    for i in range(len(sys_) - 1):
        for k in range(ns - 1):
            a = i * ns + k
            F.append((a, a + 1, a + 1 + ns, a + ns))
    add(V, F, 10, w_saddle)
    seat_v = list(V)

    def seat(i, k):
        return seat_v[i * ns + k]
    for (si, sk, out, upw, fw_, L) in ((1, 2, 0.32, 0.8, 0.5, 0.32), (1, ns - 3, 0.32, 0.8, 0.5, 0.32),
                                       (len(sys_) - 2, 3, 0.2, 0.9, -0.35, 0.3), (len(sys_) - 2, ns - 4, 0.2, 0.9, -0.35, 0.3)):
        base = seat(si, sk)
        side = 1 if base.x > 0 else -1
        d = (X * side * out + Z * upw + fwd * fw_).normalized()
        path = []
        for t in np.linspace(-0.25, 1.0, 6):
            tt = max(t, 0.0)
            curl = fwd * (0.12 * L * tt * tt) if fw_ > 0 else -fwd * (0.1 * L * tt * tt)
            path.append(base + d * (L * t) + curl - Z * (0.06 * L * tt * tt))
        hv, hf = sweep_tube(path, 0.06, nsec=6, cap=True, taper=lambda u: 1.0 - 0.55 * u)
        add(hv, hf, 10, w_saddle)
        sv_, sf_ = stud(path[-1] + d * 0.012, d, 0.035, 0.03)
        add(sv_, sf_, 14, w_saddle)

    # ---------------------------------------------------------------- girth (under the belly, behind the elbows)
    yg = -0.62
    cg = zc(yg)[0]
    pts, dirs = [], []
    for th in np.linspace(72, 288, 17):
        a = math.radians(th)
        pts.append(Vector((0, yg, cg)))
        dirs.append(Vector((math.sin(a), 0, math.cos(a))))
    gv, gf, _, _ = strap_on_surface(bvh, pts, dirs, 0.15, 0.03, lift=0.012)
    add(gv, gf, 13, [surf_w(v) for v in gv])

    # ---------------------------------------------------------------- breast strap with phalerae
    yc, zs = -1.30, 2.78
    pts, dirs = [], []
    phis = list(np.linspace(-100, 100, 21))
    for ph in phis:
        a = math.radians(ph)
        rise = 0.42 * (abs(ph) / 100) ** 1.6
        pts.append(Vector((0, yc, zs + rise)))
        dirs.append(Vector((math.sin(a), -math.cos(a), 0.12)))
    bv, bf, bs, bn = strap_on_surface(bvh, pts, dirs, 0.13, 0.03, lift=0.012)
    add(bv, bf, 13, [surf_w(v) for v in bv])
    for ph, r in ((0, 0.12), (-40, 0.085), (40, 0.085)):
        i = min(range(len(phis)), key=lambda j: abs(phis[j] - ph))
        c = bs[i] + bn[i] * 0.045
        dv, df = disc(c, bn[i], r, 0.025, n=12)
        add(dv, df, 14, surf_w(bs[i]))
    for ph in (-80, -62, -22, 22, 62, 80):
        i = min(range(len(phis)), key=lambda j: abs(phis[j] - ph))
        c = bs[i] + bn[i] * 0.04
        dv, df = stud(c, bn[i], 0.03, 0.025)
        add(dv, df, 14, surf_w(bs[i]))

    # ---------------------------------------------------------------- bridle
    cen = []
    for y in np.linspace(-2.55, -3.32, 8):
        cen.append(Vector((0, y, zc(y)[0])))
    P, M = cen[0], cen[-1]
    a_ = (M - P).normalized()
    L = (M - P).length
    U = (Z - a_ * Z.dot(a_)).normalized()                      # the face's front (forehead side)

    def head_ring(u, angs, width):
        pts, dirs = [], []
        c = P + a_ * (L * u)
        for g in angs:
            g = math.radians(g)
            pts.append(c)
            dirs.append((U * math.cos(g) + X * math.sin(g)).normalized())
        return strap_on_surface(bvh, pts, dirs, width, 0.022, lift=0.01)
    for (u, angs, wd) in ((0.74, list(np.linspace(-180, 180, 19)), 0.075),       # noseband (closed loop)
                          (0.10, list(np.linspace(-75, 75, 9)), 0.06)):         # browband
        v_, f_, s_, n_ = head_ring(u, angs, wd)
        add(v_, f_, 13, [surf_w(v) for v in v_])
    # crown + cheek pieces: left bit -> up the left cheek -> over the poll behind the ears -> down the right cheek
    pts, dirs = [], []
    for u in np.linspace(0.84, 0.08, 9):
        pts.append(P + a_ * (L * u))
        dirs.append((X * 1.0 - U * 0.25).normalized())
    for g in np.linspace(80, -80, 9):
        g = math.radians(g)
        pts.append(P - a_ * (L * 0.06))
        dirs.append((U * (math.cos(g) * 0.4) + Z * (math.cos(g) * 0.6) + X * math.sin(g)).normalized())
    for u in np.linspace(0.08, 0.84, 9):
        pts.append(P + a_ * (L * u))
        dirs.append((-X * 1.0 - U * 0.25).normalized())
    cv_, cf_, cs_, cn_ = strap_on_surface(bvh, pts, dirs, 0.06, 0.022, lift=0.01, reach=0.5)
    add(cv_, cf_, 13, [surf_w(v) for v in cv_])
    bits = []
    for side in (1, -1):
        c = P + a_ * (L * 0.9)
        p, n = hit(c, (X * side - U * 0.35).normalized(), 0.035)
        ring = [p + (a_ * math.cos(t) + U * math.sin(t)) * 0.07 for t in np.linspace(0, 2 * math.pi, 11)[:-1]]
        ring.append(ring[0])
        rv, rf = sweep_tube(ring, 0.016, nsec=4, cap=False, up=X)
        add(rv, rf, 14, surf_w(p))
        bits.append((p - U * 0.07, side))
    # reins: from each bit ring, along the neck, to the front of the saddle
    end = seat(1, ns // 2) + Z * 0.06
    for (b, side) in bits:
        w_b = surf_w(b)
        path, wl = [], []
        n_ = 14
        for i in range(n_):
            t = i / (n_ - 1)
            p = b.lerp(end, t)
            h_ = bvh.ray_cast(Vector((side * 3.0, p.y, p.z)), Vector((-side, 0, 0)), 6.0)[0]
            if h_ is not None and 0.05 < t < 0.95:
                p.x = side * max(abs(p.x), abs(h_.x) + 0.05)
            p = p - Z * (0.28 * math.sin(math.pi * t))
            path.append(p)
            mix_ = {}
            for g, x in w_b.items():
                mix_[g] = mix_.get(g, 0) + x * (1 - t)
            for g, x in w_saddle.items():
                mix_[g] = mix_.get(g, 0) + x * t
            top = sorted(mix_.items(), key=lambda kv: -kv[1])[:4]
            tt = sum(x for _, x in top)
            wl.append({g: x / tt for g, x in top})
        rv, rf = sweep_tube(path, 0.03, nsec=4, cap=True, flat=0.35, up=X * side)
        ws = [wl[i // 4] for i in range(len(rv))]
        add(rv, rf, 13, ws)

    # ---------------------------------------------------------------- objects in bind space
    objs = []
    for idx, (verts, faces, regs, ws) in enumerate(parts):
        bind = [blend_mat(w, SM).inverted_safe() @ p for p, w in zip(verts, ws)]
        me = bpy.data.meshes.new(f"tack{idx}")
        me.from_pydata([tuple(v) for v in bind], [], [tuple(f) for f in faces])
        me.update()
        ob = bpy.data.objects.new(f"tack{idx}", me)
        bpy.context.scene.collection.objects.link(ob)
        ob.matrix_world = mesh.matrix_world.copy()
        for pl in me.polygons:
            pl.use_smooth = True
        at = me.attributes.new("region", "INT", "FACE")
        at.data.foreach_set("value", [int(r) for r in regs])
        for g in mesh.vertex_groups:
            ob.vertex_groups.new(name=g.name)
        for i, w in enumerate(ws):
            for g, x in w.items():
                ob.vertex_groups[g].add([i], x, "REPLACE")
        objs.append(ob)
    pose_at(arm, None, 0)
    tri = sum(len(f) - 2 for (_, fs, _, _) in parts for f in fs)
    log(f"warhorse: tack {len(parts)} parts, {tri} triangles")
    return objs


def lengthen_horns(arm, mesh, stretch=1.5, region=1):
    """The cow's short horns -> an aurochs' long horns: each horn (faces of the pale source colour) is
    stretched away from its root ring and curled forward and up, more toward the tip. Edited in the
    undeformed (bind = standing) mesh, so the Head weights the horns already carry are untouched."""
    import numpy as np
    me = mesh.data
    reg = np.zeros(len(me.polygons), int)
    me.attributes["region"].data.foreach_get("value", reg)
    Mw = mesh.matrix_world
    Mi = Mw.inverted()
    W = [Mw @ v.co for v in me.vertices]
    pose_at(arm, None, 0)
    f = forward_axis(arm)
    horn_f = [p for p in me.polygons if reg[p.index] == region]
    log(f"  horn faces {len(horn_f)}")
    hv = {v for p in horn_f for v in p.vertices}
    other = {v for p in me.polygons if reg[p.index] != region for v in p.vertices}
    ring = hv & other                                   # root ring: shared with the head
    centre = sum((W[v] for v in hv), Vector()) / len(hv)
    left = Vector((0, 0, 1)).cross(f)
    for side in (1, -1):
        hs = [v for v in hv if (W[v] - centre).dot(left) * side > 0]
        rs = [v for v in ring if (W[v] - centre).dot(left) * side > 0]
        if not hs:
            log(f"  horn {side:+d}: no vertices")
            continue
        if not rs:                                     # separate horn shell: its root = the part nearest the skull
            dmid = sorted(hs, key=lambda v: abs((W[v] - centre).dot(left)))
            rs = dmid[:max(3, len(hs) // 7)]
        base = sum((W[v] for v in rs), Vector()) / len(rs)
        tip = max(hs, key=lambda v: (W[v] - base).length)
        axis = (W[tip] - base).normalized()
        L = max((W[v] - base).dot(axis) for v in hs)
        lat_dir = left * side if (W[tip] - base).dot(left * side) > 0 else -left * side
        target = (f * 0.62 + Vector((0, 0, 1)) * 0.6 + lat_dir * 0.38).normalized()
        qfull = axis.rotation_difference(target)
        for v in hs:
            if v in rs:
                continue
            rel = W[v] - base
            s = max(0.0, rel.dot(axis) / L)
            rel = rel + axis * (rel.dot(axis) * (stretch - 1.0))
            q = Quaternion().slerp(qfull, min(1.0, s * s * 1.1))
            me.vertices[v].co = Mi @ (base + q @ rel)
        log(f"  horn {side:+d}: {len(hs)} verts, length {L:.2f} -> ~{L * stretch:.2f} units")
    me.update()


def skin_mats(arm, mesh):
    """Per bone: 4x4 that takes an undeformed mesh-local vertex to its world position in the CURRENT pose
    (Blender's armature deform: world = A . pose . rest^-1 . A^-1 . M . co)."""
    A, Ai, Mw = arm.matrix_world, arm.matrix_world.inverted(), mesh.matrix_world
    return {pb.name: A @ pb.matrix @ pb.bone.matrix_local.inverted() @ Ai @ Mw for pb in arm.pose.bones}


def blend_mat(w, SM):
    M = Matrix(((0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0)))
    for g, x in w.items():
        if g in SM:
            M = M + SM[g] * x
    return M


def weights_at(body, vw, fi, loc, bverts, bpolys):
    from mathutils.interpolate import poly_3d_calc
    poly = bpolys[fi]
    ws = poly_3d_calc([bverts[i] for i in poly], loc)
    w = {}
    for i, k in zip(poly, ws):
        for g, x in vw[i].items():
            w[g] = w.get(g, 0.0) + x * k
    top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
    tt = sum(x for _, x in top) or 1.0
    return {g: x / tt for g, x in top if x / tt > 0.01}


def vertex_weights(ob):
    names = [g.name for g in ob.vertex_groups]
    vw = [dict() for _ in ob.data.vertices]
    for v in ob.data.vertices:
        for g in v.groups:
            if g.weight > 1e-4:
                vw[v.index][names[g.group]] = g.weight
    return vw


def lock_geo(root, nrm, d, length, width, side_hint, rng, gravity=0.25, segs=(0.0, 0.3, 0.62, 0.86), flat=0.42):
    """One mane lock: a flattened 3-sided tube that tapers to a point, bending under gravity.
    Returns verts, faces, per-vertex (t along 0..1, k around 0..2 / -1 tip)."""
    down = Vector((0, 0, -1))
    pts, frames = [], []
    for t in list(segs) + [1.0]:
        p = root + d * (length * t) + down * (length * gravity * t * t) + side_hint * (length * 0.08 * math.sin(t * 2.2 + rng))
        pts.append(p)
    verts, tk = [], []
    n = len(pts)
    for i in range(n - 1):
        tan = (pts[i + 1] - pts[i]).normalized()
        a1 = nrm - tan * nrm.dot(tan)
        a1 = a1.normalized() if a1.length > 1e-6 else tan.orthogonal().normalized()
        a2 = tan.cross(a1).normalized()
        t = segs[i]
        r = width * (1.0 - 0.6 * t) * (1.0 if i else 1.05)
        for k in range(3):
            ang = math.radians(90 + 120 * k)
            verts.append(pts[i] + a2 * (math.cos(ang) * r) + a1 * (math.sin(ang) * r * flat))
            tk.append((t, k))
    verts.append(pts[-1])
    tk.append((1.0, -1))
    faces = []
    for i in range(n - 2):
        for k in range(3):
            a, b = i * 3 + k, i * 3 + (k + 1) % 3
            faces.append((a, b, b + 3, a + 3))
    tip = len(verts) - 1
    for k in range(3):
        a, b = (n - 2) * 3 + k, (n - 2) * 3 + (k + 1) % 3
        faces.append((a, b, tip))
    faces.append((2, 1, 0))                    # root cap: never an open, dark tube end
    return verts, faces, tk


LION_RECT = (0.362, 0.800, 0.888, 0.912)     # free texture space in the tiger atlas (glTF uv, v down); 4 lock tones side by side


def prep_lion(n_locks=205, seed=7, use_shell=False):
    import random
    import numpy as np
    from mathutils.bvhtree import BVHTree
    rnd = random.Random(seed)
    reset()
    arm, mesh = import_glb(SRC / "tiger.glb")
    mark_original(mesh)
    me = mesh.data
    for uvl in [u for u in me.uv_layers if u.name != "UVMap"]:
        me.uv_layers.remove(uvl)
    pose_at(arm, "Walk", 0.0)
    bpy.context.view_layer.update()
    S = evaluated_world_verts(mesh)
    f = forward_axis(arm)
    left = Vector((0, 0, 1)).cross(f)
    polys = [tuple(p.vertices) for p in me.polygons]
    sv = [Vector(x) for x in S.tolist()]
    bvh = BVHTree.FromPolygons(sv, polys)
    vw = vertex_weights(mesh)
    SM = skin_mats(arm, mesh)
    # check the inverse-skin path on body vertices
    err = 0.0
    for vi in range(0, len(me.vertices), 97):
        Mb = blend_mat(vw[vi], SM)
        err = max(err, ((Mb @ me.vertices[vi].co) - sv[vi]).length)
    log(f"lion: skin reconstruction max error {err:.2e} (units)")
    al = np.array([v.dot(f) for v in sv])
    lat0 = float(np.median([v.dot(left) for v in sv]))
    zz = S[:, 2]

    def wsum(w, keys):
        return sum(x for g, x in w.items() if any(k in g for k in keys))
    # candidate points: area-weighted samples over the stand-pose surface
    tri = [(polys[i], i) for i in range(len(polys))]
    areas = np.array([((sv[p[1]] - sv[p[0]]).cross(sv[p[2]] - sv[p[0]])).length / 2 for p, _ in tri])
    cum = np.cumsum(areas) / areas.sum()
    cands = []
    for _ in range(24000):
        ti = int(np.searchsorted(cum, rnd.random()))
        p, fi = tri[min(ti, len(tri) - 1)]
        a, b = rnd.random(), rnd.random()
        if a + b > 1:
            a, b = 1 - a, 1 - b
        loc = sv[p[0]] + (sv[p[1]] - sv[p[0]]) * a + (sv[p[2]] - sv[p[0]]) * b
        w = weights_at(mesh, vw, fi, loc, sv, polys)
        along, z, lat = loc.dot(f), loc.z, loc.dot(left) - lat0
        if wsum(w, ["Ponytail", "Bone0", "Clavicle", "UpperArm", "Forearm", "Hand", "Finger"]) > 0.25:
            continue
        zone = None
        if 0.80 <= along <= 0.985 and wsum(w, ["Head_06"]) > 0.5 and z >= 1.06:
            if along > 0.95 and z < 1.30:
                if along < 1.0 and abs(lat) > 0.13:
                    zone = "cheek"          # the ruff that frames the face, behind the eyes
                else:
                    continue                # keep the face itself clear
            else:
                zone = "head"
        elif 0.86 <= along <= 0.99 and z < 1.06 and wsum(w, ["Head_06", "Neck_05"]) > 0.5 and wsum(w, ["Bone01"]) < 0.2:
            zone = "cheek"
        elif 0.54 <= along < 0.86:
            zone = "neck"
        elif 0.40 <= along < 0.56 and (z > 1.36 or z < 1.16):
            zone = "chest"
        if zone:
            cands.append((loc, fi, w, zone))
    # Poisson thinning to the target count
    rr = 0.12
    for _ in range(30):
        kept = []
        for c in cands:
            if all((c[0] - k[0]).length >= rr for k in kept):
                kept.append(c)
        if abs(len(kept) - n_locks) <= 4:
            break
        rr *= (len(kept) / n_locks) ** 0.5
    log(f"lion: {len(kept)} mane locks (spacing {rr:.3f} units) from {len(cands)} candidates")
    # ---- the mane's bulk: an inflated shell over the neck / back of the head / chest (the tiger's own faces,
    # pushed out along the standing-pose normal, tapering to zero at the edge so it meets the coat)
    def vzone(i):
        w = vw[i]
        along, z, lat = al[i], zz[i], sv[i].dot(left) - lat0
        if wsum(w, ["Ponytail", "Bone0", "Clavicle", "UpperArm", "Forearm", "Hand", "Finger"]) > 0.2:
            return None
        if 0.80 <= along <= 0.97 and wsum(w, ["Head_06"]) > 0.5 and z >= 1.12 and not (along > 0.93 and z < 1.32):
            return 0.055
        if 0.86 <= along <= 0.97 and z < 1.12 and wsum(w, ["Bone01"]) < 0.1 and abs(lat) > 0.06:
            return 0.05
        if 0.55 <= along < 0.86:
            return 0.085
        if 0.44 <= along < 0.55 and (z > 1.38 or z < 1.14):
            return 0.07
        return None
    zone_off = {i: vzone(i) for i in range(len(sv))}
    zone_off = {i: o for i, o in zone_off.items() if o}
    shell_faces = [pi for pi, pv in enumerate(polys) if all(v in zone_off for v in pv)] if use_shell else []
    sverts = sorted({v for pi in shell_faces for v in polys[pi]})
    # hop distance from the shell's boundary (edges used by one shell face)
    from collections import defaultdict, deque
    ecount = defaultdict(int)
    adj = defaultdict(set)
    for pi in shell_faces:
        pv = polys[pi]
        for a_, b_ in zip(pv, pv[1:] + pv[:1]):
            ecount[tuple(sorted((a_, b_)))] += 1
            adj[a_].add(b_)
            adj[b_].add(a_)
    hop = {v: None for v in sverts}
    dq = deque()
    for (a_, b_), c in ecount.items():
        if c == 1:
            for v in (a_, b_):
                if hop[v] is None:
                    hop[v] = 0
                    dq.append(v)
    while dq:
        v = dq.popleft()
        for u in adj[v]:
            if u in hop and hop[u] is None:
                hop[u] = hop[v] + 1
                dq.append(u)
    vn = [Vector((0, 0, 0)) for _ in sv]
    for pv in polys:
        n_ = (sv[pv[1]] - sv[pv[0]]).cross(sv[pv[2]] - sv[pv[0]])
        for v in pv:
            vn[v] += n_
    vn = [x.normalized() for x in vn]
    shell_off = {}
    SV, SW, SUV = [], [], []
    sidx = {}
    for v in sverts:
        h_ = hop[v] if hop[v] is not None else 3
        o_ = zone_off[v] * min(1.0, h_ / 2.5) * (0.8 + 0.4 * rnd.random())
        shell_off[v] = o_
        pw = sv[v] + vn[v] * o_
        Mi = blend_mat(vw[v], SM).inverted_safe()
        sidx[v] = len(SV)
        SV.append(Mi @ pw)
        SW.append(vw[v])
        ang = math.atan2(sv[v].dot(left) - lat0, sv[v].z - 1.22)
        SUV.append(((al[v] - 0.42) / (0.99 - 0.42), abs(ang) / math.pi))
    SF = [tuple(sidx[v] for v in polys[pi]) for pi in shell_faces]
    shell_tris = sum(len(fc) - 2 for fc in SF)
    from mathutils.kdtree import KDTree
    kd = KDTree(max(len(sverts), 1))
    for v in sverts:
        kd.insert(sv[v], v)
    kd.balance()
    budget = (8000 - 4650 - shell_tris - 10 * 16) // 16
    if len(kept) > budget:
        kept = kept[:budget]
    log(f"lion: shell {len(SV)} vertices / {shell_tris} triangles; locks kept {len(kept)} (budget {budget})")
    V, F, UV, W, R = [], [], [], [], []
    down = Vector((0, 0, -1))
    for (loc, fi, w, zone) in kept:
        nrm = bvh.find_nearest(loc)[1].normalized()          # the tiger's winding is outward (checked in the render)
        jit = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.18
        jit *= 0.7
        if zone == "head":
            d = nrm * 0.72 - f * 0.6 + Vector((0, 0, 0.1)) + jit
            L, wd, grav, tone = rnd.uniform(0.13, 0.18), rnd.uniform(0.065, 0.085), 0.22, rnd.choice((0, 0, 1))
        elif zone == "cheek":
            d = nrm * 0.7 - f * 0.45 + down * 0.3 + jit
            L, wd, grav, tone = rnd.uniform(0.11, 0.15), rnd.uniform(0.06, 0.075), 0.35, rnd.choice((0, 0, 0, 1))
        elif zone == "neck":
            d = nrm * 0.72 - f * 0.45 + down * (0.3 * max(0.0, -nrm.z) + 0.05) + jit
            L, wd, grav, tone = rnd.uniform(0.21, 0.29), rnd.uniform(0.08, 0.105), 0.45 - 0.25 * max(0.0, nrm.z), rnd.choice((0, 1, 1, 2, 3))
        else:
            d = nrm * 0.55 - f * 0.2 + down * 0.7 + jit
            L, wd, grav, tone = rnd.uniform(0.22, 0.3), rnd.uniform(0.08, 0.1), 0.55, rnd.choice((1, 2, 3, 3))
        d.normalize()
        _, nv, dist = kd.find(loc) if sverts else (None, None, None)
        lift = shell_off.get(nv, 0.0) if dist is not None and dist < 0.08 else 0.0
        root = loc + nrm * (lift * 0.5 - 0.03) - d * 0.03
        side = nrm.cross(d).normalized() if nrm.cross(d).length > 1e-6 else left
        verts, faces, tk = lock_geo(root, nrm, d, L, wd, side, rnd.uniform(0, 6.28), gravity=grav, segs=(0.0, 0.45, 0.82), flat=0.5)
        Mb = blend_mat(w, SM)
        Mi = Mb.inverted_safe()
        o = len(V)
        V += [Mi @ p for p in verts]
        F += [tuple(i + o for i in fc) for fc in faces]
        W += [w] * len(verts)
        R += [20] * len(faces)
        UV += [(t, k, tone) for (t, k) in tk]
    # tail tuft: short dark locks around the last tail bone, weighted rigidly to it
    tb = "Bip01 Tail3_044"
    tail_v = [i for i, w in enumerate(vw) if w.get(tb, 0) > 0.6]
    tip_i = min(tail_v, key=lambda i: sv[i].dot(f))
    tip = sv[tip_i]
    tdir = (tip - sum((sv[i] for i in tail_v), Vector()) / len(tail_v)).normalized()
    for k in range(10):
        ang = 2 * math.pi * k / 10 + (0.3 if k % 2 else 0.0)
        a1 = tdir.orthogonal().normalized()
        a2 = tdir.cross(a1)
        off = (a1 * math.cos(ang) + a2 * math.sin(ang))
        root = tip - tdir * 0.07 + off * 0.012
        d = (tdir * 0.85 + off * (0.55 if k % 2 else 0.3) + down * 0.15).normalized()
        verts, faces, tk = lock_geo(root, off, d, rnd.uniform(0.09, 0.13), 0.042, off.cross(d).normalized(), ang,
                                    gravity=0.25, segs=(0.0, 0.45, 0.8), flat=0.7)
        w = {tb: 1.0}
        Mi = blend_mat(w, SM).inverted_safe()
        o = len(V)
        V += [Mi @ p for p in verts]
        F += [tuple(i + o for i in fc) for fc in faces]
        W += [w] * len(verts)
        R += [21] * len(faces)
        UV += [(t, kk, 4) for (t, kk) in tk]
    so = len(V)
    V += SV
    F += [tuple(i + so for i in fc) for fc in SF]
    W += SW
    R += [22] * len(SF)
    UV += [("shell", uu, vv) for (uu, vv) in SUV]
    # mesh-local coordinates already (inverse skin gives undeformed mesh-local)
    lm = bpy.data.meshes.new("mane")
    lm.from_pydata([tuple(v) for v in V], [], F)
    lm.update()
    lo = bpy.data.objects.new("mane", lm)
    bpy.context.scene.collection.objects.link(lo)
    lo.matrix_world = mesh.matrix_world.copy()
    for p in lm.polygons:
        p.use_smooth = True
    at = lm.attributes.new("region", "INT", "FACE")
    at.data.foreach_set("value", R)
    # UVs: every lock samples its tone's sub-rectangle of LION_RECT (u along the lock, v around it)
    uvl = lm.uv_layers.new(name="UVMap")
    u0, v0, u1, v1 = LION_RECT
    nt = 6
    for p in lm.polygons:
        if UV[lm.loops[p.loop_indices[0]].vertex_index][0] == "shell":
            for li in p.loop_indices:
                _, su, sv_ = UV[lm.loops[li].vertex_index]
                a0, a1 = u0 + (u1 - u0) * 5 / nt + 0.004, u0 + (u1 - u0) * 6 / nt - 0.004
                uu = a0 + (a1 - a0) * min(max(su, 0.0), 1.0)
                vv = v0 + 0.006 + (v1 - v0 - 0.012) * min(max(sv_, 0.0), 1.0)
                uvl.data[li].uv = (uu, 1.0 - vv)
            continue
        ks = [UV[lm.loops[li].vertex_index][1] for li in p.loop_indices]
        for li in p.loop_indices:
            t, k, tone = UV[lm.loops[li].vertex_index]
            if k == -1:
                kk = 1.0 if 2 in ks and 0 in ks else 0.5
            else:
                kk = k / 3.0
                if k == 0 and 2 in ks:
                    kk = 1.0
            su0 = u0 + (u1 - u0) * tone / nt + 0.004
            su1 = u0 + (u1 - u0) * (tone + 1) / nt - 0.004
            uu = su0 + (su1 - su0) * (0.03 + 0.94 * t)
            vv = v0 + 0.006 + (v1 - v0 - 0.012) * kk
            uvl.data[li].uv = (uu, 1.0 - vv)
    for g in mesh.vertex_groups:
        lo.vertex_groups.new(name=g.name)
    for i, w in enumerate(W):
        for g, x in w.items():
            lo.vertex_groups[g].add([i], x, "REPLACE")
    pose_at(arm, None, 0)
    join_into(mesh, [lo])
    tris = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
    log(f"lion: mesh now {tris} triangles ({len(F)} mane/tuft faces)")
    dump_geo(mesh, arm, WORK / "lion_geo.npz", "UVMap", stand=("Walk", 0.0))
    render_cells(mesh, [("Walk", 0.0, 0, 6), ("Walk", 0.0, 50, 15), ("Walk", 0.0, 90, 5)], WORK / "lion_prep.png",
                 cell=(512, 384), cols=3)


def cmd_prep(args):
    WORK.mkdir(parents=True, exist_ok=True)
    for sp in args:
        t0 = time.time()
        {"leopard": prep_leopard, "warhorse": prep_warhorse, "aurochs": prep_aurochs, "lion": prep_lion}[sp]()
        log(f"prep {sp}: {time.time() - t0:.0f} s")


def cmd_strips(args):
    """strips <glb> <out.png> [n]: every clip, side view, n evenly spaced times per clip (one row per clip)."""
    src, out = args[0], args[1]
    n = int(args[2]) if len(args) > 2 else 6
    reset()
    arm, ob = import_glb(src)
    clips = sorted(a.name for a in bpy.data.actions)
    views = [(c, k / (n - 1), 0, 6) for c in clips for k in range(n)]
    log("clips", clips)
    render_cells(ob, views, out, cell=(256, 160), cols=n)


LOOK_POSES = {   # species -> [(label, clip, fraction)] for the QC renders
    "leopard": [("idle", "stand_idle", 0.3), ("run", "run", 0.3), ("attack", "jump regular", 0.45)],
    "tiger": [("idle", "stand_idle", 0.3), ("run", "Run", 0.3), ("attack", "Attack", 0.45)],
    "lion": [("idle", "stand_idle", 0.3), ("run", "Run", 0.3), ("attack", "Attack", 0.45)],
    "warhorse": [("idle", "Idle", 0.3), ("run", "Gallop", 0.3), ("attack", "Attack_Kick", 0.45)],
    "aurochs": [("idle", "Idle", 0.3), ("run", "Gallop", 0.3), ("attack", "Attack_Headbutt", 0.45)],
}


def cmd_look(args):
    """qc/beast_<species>_<idle|run|attack>.png: side, three-quarter and from above, under a hard sun."""
    for sp in args:
        for label, clip, frac in LOOK_POSES[sp]:
            reset()
            arm, ob = import_glb(GAME / SPECIES[sp]["out"])
            render_cells(ob, [(clip, frac, 0, 6), (clip, frac, 40, 16), (clip, frac, 15, 68)],
                         QC / f"beast_{sp}_{label}.png", cell=(512, 384), cols=3)


def blender_main(args):
    cmd, rest = args[0], args[1:]
    if cmd == "lookfile":
        cmd_lookfile(rest)
    elif cmd == "strips":
        cmd_strips(rest)
    elif cmd == "prep":
        cmd_prep(rest)
    elif cmd == "look":
        cmd_look(rest)
    else:
        print(__doc__)
        return 1
    return 0
# ---- BLENDER-STAGES-END ----


# ================================================================================================
# System-Python stages: paint, assemble, check
# ================================================================================================
MATERIAL = {   # species -> material settings (all lit metallic-roughness; no unlit, no BLEND)
    "leopard": {"roughness": 0.86, "alpha": "OPAQUE"},
    "tiger": {"roughness": 0.80, "alpha": "MASK"},         # cheek ruff + whisker cards are alpha cut-outs
    "lion": {"roughness": 0.84, "alpha": "MASK"},
    "warhorse": {"roughness": 1.0, "alpha": "OPAQUE"},     # roughness/metal from the MR map (tack)
    # (fix-3: roughness 0.82 read as a glossy black hide; the hair-detailed coat is stored at q78 so the file
    # stays no larger than its source, the size gate in check())
    "aurochs": {"roughness": 0.9, "alpha": "OPAQUE", "q": 78},
}
ANIM_TOL = {"deg": 0.12, "frac": 0.00035}
# yaw that turns each source's own forward (head minus tail root, measured from its clips) onto +Z
FACING_YAW = {"leopard": -math.pi / 2, "tiger": math.pi / 2, "lion": math.pi / 2}
_PAN = lambda s: [x + "_panthArma" for x in s.split()]
_TIG_LEGS = [f"Bip01 {s} {p}" for s in "LR" for p in ("Clavicle", "UpperArm", "Forearm", "Hand", "Finger0", "Thigh", "Calf", "HorseLink", "Foot", "Toe0")]
_TIG = {"spine": ["Bip01 Spine_02", "Bip01 Spine1_03", "Bip01 Spine2_04"], "neck": ["Bip01 Neck_05"], "head": ["Bip01 Head_06"],
        "tail": ["Bip01 Tail_041", "Bip01 Tail1_042", "Bip01 Tail2_043", "Bip01 Tail3_044"], "legs": _TIG_LEGS}
AUTHOR = {   # authored stand idle / flinch / side-fall death (tools/cast/beast_author.py)
    # the leopard stands on its upright walk's first frame, all four feet down and the back level (fix-3:
    # 'sits' @ 0 had the chest high and the haunches low, a cat sitting up when seen from the front; two
    # walk frames averaged folded the legs under a floating body -- looked at, rejected)
    "leopard": {"stand": ("walk regular", 0.0), "lying": ("idle", 0.3),
                "names": {"spine": _PAN("back chest"), "neck": _PAN("neck"), "head": _PAN("head"),
                          "tail": _PAN("tail1 tail2 tail3 tail4 tail5 TAIL6"),
                          "legs": _PAN("shoulder.L arm.L shoulder.R arm.R hip.L knee.L foot.L toes.L hip.R knee.R foot.R toes.R fingers.R finngers.L")}},
    "tiger": {"stand": ("Howl", 0.0), "lying": ("Idle_Lie Prone", 0.1), "names": _TIG},
    "lion": {"stand": ("Howl", 0.0), "lying": ("Idle_Lie Prone", 0.1), "names": _TIG},
}     # key-reduction tolerances (rotation degrees, translation / model size)


def webp_bytes(png, quality=86, alpha=False):
    import io
    from PIL import Image
    im = Image.open(png)
    im = im.convert("RGBA" if alpha else "RGB")
    b = io.BytesIO()
    im.save(b, "WEBP", quality=quality, method=6)
    return b.getvalue()


def check(species_list):
    """Gate (one primitive) on a scratch folder holding only the new files, pose fidelity against the
    source at 20 sampled times per clip, file size against the source, clip names the runtime asks for."""
    import shutil
    import beast_glb as G
    gate_dir = WORK / "gate"
    shutil.rmtree(gate_dir, ignore_errors=True)
    gate_dir.mkdir(parents=True)
    for s in SPECIES:
        f = GAME / SPECIES[s]["out"]
        if f.exists():
            shutil.copy(f, gate_dir / f.name)
    r = subprocess.run(["node", str(GAME / "tools" / "ingest_assets.mjs"), "gate", str(gate_dir)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    gate_ok = r.returncode == 0 and "GATE PASSED" in r.stdout
    log("gate:", "PASSED" if gate_ok else "FAILED", r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr[-300:])
    for s in species_list:
        sp = SPECIES[s]
        out = GAME / sp["out"]
        src = SRC / f"{sp['src']}.glb"
        j, b = G.read_glb(out)
        mats = j["materials"]
        clips = [a["name"] for a in j["animations"]]
        missing = {k: v for k, v in CLIP_MAP[s].items() if v not in clips}
        pc = G.pose_compare(src, out, n=20, yaw_a=FACING_YAW.get(s, 0.0))
        rec = {
            "file": sp["out"], "length_m": sp["length_m"], "clip_map": CLIP_MAP[s], "clip_notes": CLIP_NOTES[s],
            "clips": clips, "clip_map_missing": missing, "bouts": sp["bouts"], "roster_id": sp["roster_id"],
            "credit": sp["credit"], "made_with": "blender-procedural + numpy paint (tools/cast/build_beasts.py)",
            "gate_one_primitive": gate_ok and len(j["meshes"]) == 1 and len(j["meshes"][0]["primitives"]) == 1,
            "materials_check": {"count": len(mats), "unlit": any("KHR_materials_unlit" in (m.get("extensions") or {}) for m in mats),
                                "alphaMode": [m.get("alphaMode", "OPAQUE") for m in mats]},
            "uv": "TEXCOORD_0" in j["meshes"][0]["primitives"][0]["attributes"],
            "pose_vs_source": {"samples_per_clip": 20,
                               "max_rot_err_deg": max(v["max_rot_err_deg"] for v in pc.values()),
                               "max_joint_pos_err_frac_of_size": max(v["max_pos_err_frac"] for v in pc.values()),
                               "per_clip": pc},
            "bytes": out.stat().st_size, "source_bytes": src.stat().st_size,
            "not_larger_than_source": out.stat().st_size <= src.stat().st_size,
        }
        merge_manifest(s, rec)
        log(f"{s}: gate {rec['gate_one_primitive']} unlit {rec['materials_check']['unlit']} alpha {rec['materials_check']['alphaMode']} "
            f"rot err {rec['pose_vs_source']['max_rot_err_deg']} deg, {rec['bytes'] // 1024} KB <= {rec['source_bytes'] // 1024} KB "
            f"{rec['not_larger_than_source']}, missing clips {missing}")
    m = read_json(MANIFEST, {})
    m["conventions"] = {
        "units": "the source files' own units; the game's Actor scales each beast to length_m by bone span (actors.js measureRig)",
        "skeleton": "unchanged from the source file (same node names, same inverse bind matrices, same clip names)",
        "material": "one lit metallic-roughness material, WebP base colour (+ metallicRoughness map on the warhorse), "
                    "no KHR_materials_unlit, no BLEND (tiger/lion: alphaMode MASK for the cheek ruff and whisker cards)",
        "note_runtime": "actors.js prepScene -> repairMeshyMaterial forces metalness 0 / roughness 0.78 on every loaded "
                        "material; on the warhorse that switches off the bronze (metal) of the fittings. Skip the repair for "
                        "assets listed here, or accept matte bronze.",
    }
    write_json(MANIFEST, m)


BENCH = "http://localhost:8788/games/colosseum/tools/cast/viewer.html"
SHOT_KEYS = [("idle", 0.35, "beastFight"), ("idle", 0.35, "beastClose"), ("run", 0.3, "beastFight"), ("run", 0.3, "beastSide"),
             ("attack", 0.45, "beastFight"), ("hit", 0.5, "beastFight"), ("death", 1.0, "beastFight"), ("walk", 0.25, "beastClose")]


def shots(species_list, port=9777):
    """The animal on the bench beside the 1.8 m murmillo, under the bench sun + arena env probe.
    qc/beast_<species>_bench_<clip>_<cam>.jpg, probes -> beasts.json species.<s>.bench."""
    import build_helmets as BH
    QC.mkdir(parents=True, exist_ok=True)
    c = BH.CDP(port)
    c.send("Page.enable")
    c.send("Runtime.enable")
    c.send("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False})
    for s in species_list:
        sp = SPECIES[s]
        q = f"?clean=1&pause=1&env=1&body=murmillo&clip=ss_guard_idle&t=0.6&beast={sp['out']}&beastSpecies={s}&cam=beastFight"
        c.send("Page.navigate", {"url": BENCH + q})
        for _ in range(240):
            time.sleep(0.25)
            try:
                if c.eval("!!(window.__CAST__ && window.__CAST__.beastReady)"):
                    break
            except Exception:
                pass
        else:
            raise RuntimeError(f"{s}: bench did not become ready: {c.eval('window.__CAST__ && __CAST__.errors')}")
        info = c.eval("__CAST__.beast.info()")
        rec = {"info": info, "probe": {}, "errors": c.eval("__CAST__.errors.slice()")}
        for key, frac, cam in SHOT_KEYS:
            clip = CLIP_MAP[s].get(key)
            if not clip:
                continue
            js = (f"(() => {{ const B = __CAST__.beast; const r = B.play({json.dumps(clip)}, {{ loop: false }}); B.pause(true); "
                  f"B.setTime(r.seconds * {frac} - (({frac} >= 1) ? 1e-3 : 0)); B.render({json.dumps(cam)}); "
                  f"return Object.assign(B.probe(), {{ seconds: r.seconds }}); }})()")
            pr = c.eval(js)
            rec["probe"][f"{key}_{cam}"] = pr
            time.sleep(0.3)
            c.eval(f"__CAST__.beast.render({json.dumps(cam)})")
            f = QC / f"beast_{s}_bench_{key}_{cam}.jpg"
            c.shot(f)
            log(s, key, cam, json.dumps(pr))
        rec["errors_after"] = c.eval("__CAST__.errors.slice()")
        merge_manifest(s, {"bench": rec})


def to_jpg(species):
    from PIL import Image
    for f in QC.glob(f"beast_{species}_*.png"):
        Image.open(f).convert("RGB").save(f.with_suffix(".jpg"), quality=88)
        f.unlink()


def run_blender(args, timeout=3600):
    r = subprocess.run([BLENDER, "-b", "--python", str(Path(__file__).resolve()), "--"] + list(args),
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    for line in r.stdout.splitlines():
        if line.startswith("[beasts]") or "Error" in line or "Traceback" in line:
            print(line, flush=True)
    if r.returncode != 0 or "Traceback" in r.stdout + r.stderr:
        print(r.stderr[-3000:])
        raise SystemExit(f"blender {args} failed")


def cmd_paint(species):
    import beast_paint as BP
    t0 = time.time()
    if species == "leopard":
        g = BP.Geo(WORK / "leopard_geo.npz")
        img = BP.paint_leopard(g, WORK / "leopard_ao.png")
        BP.save_rgb(WORK / "leopard_base.png", img)
    elif hasattr(BP, f"paint_{species}"):
        getattr(BP, f"paint_{species}")(WORK)
    else:
        raise SystemExit(f"no painter for {species}")
    log(f"paint {species}: {time.time() - t0:.0f} s")


def geo_to_source_space(geo, j, binb, prim):
    """Affine map Blender mesh-local -> source glTF mesh space, fitted on the vertices that still carry
    their source index. Returns (A 3x3, t 3, residual_max)."""
    import numpy as np
    import beast_glb as G
    src, _ = G.prim_arrays(j, binb, prim)
    P = src["POSITION"].astype(np.float64)
    if hasattr(geo, "co0"):                       # rebuilt bodies: fitted on the imported mesh before any change
        X, Y = geo.co0.astype(np.float64), P
    else:
        m = geo.src_index >= 0
        X = geo.co[m].astype(np.float64)
        Y = P[geo.src_index[m]]
    Xh = np.hstack([X, np.ones((len(X), 1))])
    sol, *_ = np.linalg.lstsq(Xh, Y, rcond=None)
    A, t = sol[:3].T, sol[3]
    res = np.abs(X @ A.T + t - Y).max()
    return A, t, float(res), src


def build_vertices(geo, j, binb, prim, joint_names, keep_src_uv=False):
    """Final vertex arrays in the source mesh space. A vertex = unique (vertex, uv, normal) corner.
    Original vertices keep the source position / normal / joints / weights exactly."""
    import numpy as np
    import beast_glb as G
    A, t, res, src = geo_to_source_space(geo, j, binb, prim)
    log(f"  Blender->source affine fit residual {res:.2e}")
    if res > 1e-3 * np.ptp(src["POSITION"], 0).max():
        raise SystemExit("source vertex order not preserved by the importer -- cannot map")
    Ninv = np.linalg.inv(A).T
    cv, uv, nr = geo.corner_vert, geo.corner_uv, geo.corner_nrm
    key = np.round(np.hstack([cv[:, None], uv * 8192, nr * 2048]), 0)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    L = first                                       # representative corner per output vertex
    v = cv[L]
    pos = geo.co[v].astype(np.float64) @ A.T + t
    nrm = nr[L].astype(np.float64) @ Ninv.T
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    tex = np.stack([uv[L, 0], 1.0 - uv[L, 1]], 1)  # Blender v-up -> glTF v-down
    # skin: source weights for original vertices, Blender groups for new ones
    nj = len(joint_names)
    gi = [joint_names.index(g) if g in joint_names else -1 for g in geo.groups]
    J = np.zeros((len(L), 4), np.uint16)
    W = np.zeros((len(L), 4), np.float32)
    orig = geo.src_index[v]
    so = orig >= 0
    if "JOINTS_0" in src:
        J[so] = src["JOINTS_0"][orig[so]]
        W[so] = src["WEIGHTS_0"][orig[so]]
        pos[so] = src["POSITION"][orig[so]]
        if not keep_src_uv:
            pass
    new = np.where(~so)[0]
    for i in new:
        w = geo.gw[v[i]]
        order = np.argsort(-w)[:4]
        ws = np.array([w[o] if gi[o] >= 0 else 0.0 for o in order])
        if ws.sum() <= 0:
            raise SystemExit(f"vertex {v[i]} has no weight on a skin joint")
        ws = ws / ws.sum()
        J[i] = [max(gi[o], 0) for o in order]
        W[i] = ws
    W = W / W.sum(1, keepdims=True)
    idx = inv[geo.tri_loops.ravel()].astype(np.uint32)
    stats = {"vertices": int(len(L)), "triangles": int(len(geo.tri_loops)), "new_vertices": int(len(new)),
             "affine_residual": res, "max_joint": int(J.max())}
    return pos.astype(np.float32), nrm.astype(np.float32), tex.astype(np.float32), J, W.astype(np.float32), idx, stats


def smooth_normals(pos, idx):
    """Area-weighted vertex normals, shared by every vertex at the same position (UV seams welded)."""
    import numpy as np
    tri = idx.reshape(-1, 3)
    fn = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])   # |fn| = 2 x area
    key = np.round(pos / (np.ptp(pos, 0).max() * 1e-5)).astype(np.int64)
    _, grp = np.unique(key, axis=0, return_inverse=True)
    grp = grp.ravel()
    acc = np.zeros((grp.max() + 1, 3))
    for k in range(3):
        np.add.at(acc, grp[tri[:, k]], fn)
    n = acc[grp]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def assemble(species):
    import numpy as np
    import beast_glb as G
    import beast_paint as BP
    sp = SPECIES[species]
    j, binb = G.read_glb(SRC / f"{sp['src']}.glb")
    pk = G.Packer(j, binb)
    assert len(j["meshes"]) == 1 and len(j["meshes"][0]["primitives"]) == 1
    prim = j["meshes"][0]["primitives"][0]
    sk = j["skins"][0]
    joint_names = [j["nodes"][n].get("name", str(n)) for n in sk["joints"]]
    rec = {"file": sp["out"], "source": f"assets/{'mounts' if sp['src'] == 'warhorse' else 'beasts'}/{sp['src']}.glb @ git HEAD"}
    if species in ("leopard", "tiger"):
        a, idx = G.prim_arrays(j, binb, prim)
        pos, nrm, tex = a["POSITION"], a["NORMAL"], a["TEXCOORD_0"]
        J, W = a["JOINTS_0"], a["WEIGHTS_0"]
        rec["mesh"] = {"vertices": int(len(pos)), "triangles": int(len(idx) // 3), "note": "source mesh, UVs and skin unchanged"}
        if species == "leopard":
            # (fix-3, 2026-11-30) the panther's own normals are flat per face: every one of its ~1000
            # triangles lit as a facet ("visibly low-poly and faceted", critic). Smooth, area-weighted
            # normals, averaged across UV seams by position; positions, UVs and skin stay the source's.
            nrm = smooth_normals(np.asarray(pos, np.float64), np.asarray(idx).ravel()).astype(np.float32)
            rec["mesh"]["note"] += "; normals smoothed (area-weighted, welded across UV seams)"
    else:
        geo = BP.Geo(WORK / f"{species}_geo.npz")
        pos, nrm, tex, J, W, idx, st = build_vertices(geo, j, binb, prim, joint_names)
        rec["mesh"] = st
    jct = 5121 if J.max() < 256 else 5123
    attrs = {"POSITION": (pos, 5126, "VEC3", False), "NORMAL": (nrm, 5126, "VEC3", False),
             "TEXCOORD_0": (tex, 5126, "VEC2", False), "JOINTS_0": (J, jct, "VEC4", False),
             "WEIGHTS_0": (W, 5126, "VEC4", False)}
    nb = G.set_draco_primitive(pk, prim, attrs, idx)
    rec["draco_bytes"] = nb
    # material + texture
    mat = MATERIAL[species]
    base = WORK / f"{species}_base.png"
    alpha = mat["alpha"] == "MASK"
    q = mat.get("q", 86)
    wb = webp_bytes(base, q, alpha=alpha)
    mr = WORK / f"{species}_mr.png"
    mrb = webp_bytes(mr, 88) if mr.exists() else None
    G.set_webp_material(pk, prim, wb, species, roughness=mat["roughness"], metallic=0.0, alpha_mode=mat["alpha"],
                        alpha_cutoff=0.5, double_sided=bool((j.get("materials") or [{}])[0].get("doubleSided", False)),
                        mr_webp=mrb)
    rec["texture"] = {"baseColor": f"{TEX} WebP q{q} ({len(wb) // 1024} KB)" + (", alpha cut-out" if alpha else ""),
                      "metallicRoughness": f"{TEX} WebP ({len(mrb) // 1024} KB)" if mrb else None}
    rec["material"] = {"type": "lit metallic-roughness (no KHR_materials_unlit)", "alphaMode": mat["alpha"],
                       "roughness": mat["roughness"] if not mrb else "map", "metallic": 0.0 if not mrb else "map"}
    # face +Z like every other actor in the game (humans, the horse, the aurochs). The cats' source files
    # face +X (panther) / -X (tiger); Actor sets root.rotation.y = facing with no per-model offset, so they
    # walked sideways. One parent node with a yaw; skeleton, skin and clips untouched.
    yaw = FACING_YAW.get(species, 0.0)
    if yaw:
        sc = j["scenes"][j.get("scene", 0)]
        j["nodes"].append({"name": f"{species}_facing", "rotation": [0.0, math.sin(yaw / 2), 0.0, math.cos(yaw / 2)],
                           "children": list(sc["nodes"])})
        sc["nodes"] = [len(j["nodes"]) - 1]
        rec["facing_fix_deg"] = round(math.degrees(yaw), 1)
    if species in AUTHOR:
        import beast_author as BA
        cfg = AUTHOR[species]
        facing = next(i for i, n in enumerate(j["nodes"]) if n.get("name") == f"{species}_facing")
        rep = BA.author(pk, facing, cfg["stand"], cfg["lying"], cfg["names"], (pos, J, W))
        rec["authored_clips"] = rep
        log(f"{species}: authored {rep['clips']} (stand from {rep['stand_from']}, death end lowest {rep['death_end_lowest']:.4f} vs ground {rep['ground_y']:.4f})")
    # animations (source + authored): tolerance reduction, int16 rotations, two shared bufferViews
    st = G.reduce_animations(pk, ANIM_TOL["deg"], ANIM_TOL["frac"])
    rec["animation_keys"] = st
    # strip extras the runtime never reads
    for n in j["nodes"]:
        n.pop("extras", None)
    j.get("asset", {}).update({"generator": "tools/cast/build_beasts.py"})
    out = GAME / sp["out"]
    size = G.write_glb(out, pk)
    rec["bytes"] = size
    rec["kb"] = round(size / 1024, 1)
    rec["source_kb"] = round((SRC / f"{sp['src']}.glb").stat().st_size / 1024, 1)
    log(f"{species}: wrote {out.relative_to(GAME)} {rec['kb']} KB (source {rec['source_kb']} KB), keys {st}")
    merge_manifest(species, rec)
    return rec


def main(argv):
    if IN_BLENDER:
        args = argv[argv.index("--") + 1:] if "--" in argv else []
        return blender_main(args)
    args = argv[1:]
    cmd = args[0] if args else "help"
    if cmd == "src":
        SRC.mkdir(parents=True, exist_ok=True)
        for rel in ("beasts/panther", "beasts/tiger", "beasts/bison", "mounts/warhorse"):
            data = subprocess.run(["git", "-C", str(REPO), "show", f"HEAD:games/colosseum/assets/{rel}.glb"],
                                  capture_output=True, check=True).stdout
            (SRC / f"{rel.split('/')[1]}.glb").write_bytes(data)
            log("extracted", rel, len(data))
        return 0
    if cmd == "paint":
        for s in args[1:]:
            cmd_paint(s)
        return 0
    if cmd == "assemble":
        for s in args[1:]:
            assemble(s)
        return 0
    if cmd == "look":
        for s in args[1:] or list(SPECIES):
            run_blender(["look", s])
            to_jpg(s)
        return 0
    if cmd == "shots":
        port = int(next((a.split("=")[1] for a in args if a.startswith("--port=")), 9777))
        shots([a for a in args[1:] if not a.startswith("--")] or list(SPECIES), port)
        return 0
    if cmd == "check":
        check(args[1:] or list(SPECIES))
        return 0
    if cmd == "all":
        sp = args[1:] or list(SPECIES)
        for s in sp:
            if s != "tiger":
                run_blender(["prep", s])
            cmd_paint(s)
            assemble(s)
        check(sp)
        for s in sp:
            run_blender(["look", s])
            to_jpg(s)
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv) or 0)
