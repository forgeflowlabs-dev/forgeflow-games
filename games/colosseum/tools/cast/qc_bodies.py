"""QC the shipped bodies: re-import assets/cast/<slug>/body.glb in a FRESH
Blender, measure it, pose it with real Mixamo clips, and render contact sheets.

    blender.exe --background --python tools/cast/qc_bodies.py -- [slug ...] [--sun]

Writes, per slug (768x768 max, Workbench, textured):
  tools/cast/qc/<slug>_rest.png   2x2: front | back / head close-up | right hand from above
  tools/cast/qc/<slug>_pose.png   2x2: guard idle | mid-slash / end of death | right hand in guard
  tools/cast/qc/<slug>_heat.png   same poses coloured by edge strain (green ok, red = edge 2x/0.5x)
                                  + guard from behind
  tools/cast/qc/<slug>_sun.png    (--sun only) EEVEE under a hard sun: with | without normal map
  tools/cast/_work/<slug>_qc.json measurements

Clip transfer mirrors what three.js does with a glTF clip on this skeleton:
every non-root bone takes the clip's LOCAL rotation verbatim and keeps its
own rest offset; the Hips take the clip's world rotation and its translation
scaled by (body hips height / X Bot hips height).
"""
import bpy, sys, json, math
from pathlib import Path
from mathutils import Matrix, Vector, Quaternion
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cast_common as C  # noqa: E402

TILE = 384


def log(*a):
    print("[qc]", " ".join(str(x) for x in a), flush=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------------------
# scene / render
# ---------------------------------------------------------------------------

def setup_workbench():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x = sc.render.resolution_y = TILE
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.color_type = "TEXTURE"
    sh.show_shadows = False
    sh.show_cavity = False
    sh.background_type = "VIEWPORT"
    sh.background_color = (0.32, 0.34, 0.38)
    sc.display.render_aa = "8"
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def aim(cam, target, eye, lens=50.0):
    cam.location = Vector(eye)
    d = Vector(target) - Vector(eye)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    cam.data.clip_start = 0.01


def frame(cam, center, size, direction, lens=50.0):
    """Orthographic camera looking along -direction at center, `size` m wide."""
    d = Vector(direction).normalized()
    aim(cam, center, Vector(center) + d * 12.0, lens)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = size
    cam.data.clip_end = 40.0


def frame_points(cam, pts, direction, margin=1.08):
    """Fit an orthographic view of the points `pts` (N,3) seen from `direction`."""
    d = Vector(direction).normalized()
    q = (-d).to_track_quat("-Z", "Y")
    right = q @ Vector((1, 0, 0))
    up = q @ Vector((0, 1, 0))
    R = np.array([right[:], up[:], d[:]])
    p = pts @ R.T
    lo, hi = p.min(0), p.max(0)
    mid = (lo + hi) / 2
    c = Vector(right) * mid[0] + Vector(up) * mid[1] + d * mid[2]
    frame(cam, c, float(max(hi[0] - lo[0], hi[1] - lo[1])) * margin, d)


def render_to(path):
    sc = bpy.context.scene
    sc.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def compose(tiles, out):
    """2x2 sheet from four tile PNGs."""
    arrs = []
    for t in tiles:
        im = bpy.data.images.load(str(t))
        w, h = im.size
        a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
        arrs.append(a)
        bpy.data.images.remove(im)
    top = np.concatenate([arrs[2], arrs[3]], axis=1)      # image rows are bottom-up
    bot = np.concatenate([arrs[0], arrs[1]], axis=1)
    sheet = np.concatenate([top, bot], axis=0)
    # 2px separators
    sheet[TILE - 1:TILE + 1, :, :3] = 0.0
    sheet[:, TILE - 1:TILE + 1, :3] = 0.0
    H, W = sheet.shape[:2]
    img = bpy.data.images.new("sheet", W, H, alpha=True)
    img.pixels[:] = sheet.ravel()
    img.filepath_raw = str(out)
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


# ---------------------------------------------------------------------------
# measurements
# ---------------------------------------------------------------------------

def evaluated_co(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    a = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", a)
    ev.to_mesh_clear()
    a = a.reshape(-1, 3)
    M = np.array(obj.matrix_world)
    return a @ M[:3, :3].T + M[:3, 3]


def measure(slug, arm, mesh):
    me = mesh.data
    infl = np.array([len(v.groups) for v in me.vertices])
    sums = np.array([sum(g.weight for g in v.groups) for v in me.vertices])
    names = {vg.index: vg.name for vg in mesh.vertex_groups}
    finger = {}
    for v in me.vertices:
        if v.groups:
            g = max(v.groups, key=lambda g: g.weight)
            n = names[g.group]
            if any(k in n for k in ("Thumb", "Index", "Middle", "Ring", "Pinky")):
                k = n.split(":")[-1].rstrip("1234")
                finger[k] = finger.get(k, 0) + 1
    co = evaluated_co(mesh)
    b = arm.data.bones
    toe = sum(((bb.tail_local - bb.head_local) for bb in b if bb.name.endswith("ToeBase")), Vector())
    imgs = {}
    for n in mesh.data.materials[0].node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image:
            imgs[n.image.name] = list(n.image.size)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    m = {
        "file_kb": round((C.OUT / slug / "body.glb").stat().st_size / 1024, 1),
        "objects": sorted(o.type for o in bpy.data.objects if o.type in ("MESH", "ARMATURE")),
        "materials": len(me.materials), "bones": len(b), "root": [bb.name for bb in b if bb.parent is None],
        "verts": len(me.vertices), "triangles": tris,
        "height_m": round(float(co[:, 2].max() - co[:, 2].min()), 3), "sole_z": round(float(co[:, 2].min()), 4),
        "xy_center": [round(float(x), 3) for x in (co[:, 0].mean(), co[:, 1].mean())],
        "hips_m": round(b["mixamorig:Hips"].head_local.z, 4),
        "toe_dir_y": round(toe.y, 3),
        "max_infl": int(infl.max()), "unweighted": int((infl == 0).sum()),
        "wsum_min": round(float(sums.min()), 4), "wsum_max": round(float(sums.max()), 4),
        "verts_led_by_finger_bones": finger, "images": imgs,
        "arm_matrix_identity": arm.matrix_world == Matrix.Identity(4),
        "mesh_matrix_identity": mesh.matrix_world == Matrix.Identity(4),
    }
    # rest-orientation round trip vs the build-time probe
    bj = C.WORK / f"{slug}_build.json"
    if bj.exists():
        probe = json.loads(bj.read_text()).get("rest_probe", {})
        err = 0.0
        for n, mat in probe.items():
            q0 = Matrix(mat).to_quaternion()
            q1 = b[n].matrix_local.to_quaternion()
            p0 = Matrix(mat).translation
            err = max(err, math.degrees(q0.rotation_difference(q1).angle), (p0 - b[n].head_local).length * 1000)
        m["rest_roundtrip_max_err_deg_or_mm"] = round(err, 3)
    return m


# ---------------------------------------------------------------------------
# clip transfer
# ---------------------------------------------------------------------------

def load_clip(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(path))
    new = [o for o in bpy.data.objects if o not in before]
    xarm = next(o for o in new if o.type == "ARMATURE")
    for o in new:
        if o.type == "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    xarm.hide_render = True
    xarm.hide_set(True)
    return xarm


def apply_pose(garm, xarm, frame_no, ratio):
    sc = bpy.context.scene
    sc.frame_set(int(frame_no))
    bpy.context.view_layer.update()
    for pg in garm.pose.bones:
        px = xarm.pose.bones.get(pg.name)
        if px is None:
            pg.matrix_basis = Matrix.Identity(4)
            continue
        bx, bg = xarm.data.bones[pg.name], garm.data.bones[pg.name]
        if bg.parent is None:
            W = xarm.matrix_world @ px.matrix
            loc, rot, _ = W.decompose()
            T = Matrix.LocRotScale(loc * ratio, rot, Vector((1, 1, 1)))
            # pose matrix in garm armature space; garm is identity in world
            rest = bg.matrix_local
            pg.matrix_basis = rest.inverted() @ (garm.matrix_world.inverted() @ T)
        else:
            rl_x = bx.parent.matrix_local.inverted() @ bx.matrix_local
            local_x = rl_x @ px.matrix_basis
            rl_g = bg.parent.matrix_local.inverted() @ bg.matrix_local
            target = Matrix.LocRotScale(rl_g.translation, local_x.to_quaternion(), Vector((1, 1, 1)))
            pg.matrix_basis = rl_g.inverted() @ target
    bpy.context.view_layer.update()


def clear_pose(garm):
    for pg in garm.pose.bones:
        pg.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


def stretch_report(arm, co_rest, co_pose, dom):
    """How far each skinned vertex lands from where its DOMINANT bone alone
    would carry it. Blending at joints moves verts a few cm; tens of cm means
    a vertex is being torn between two bones (skirt between the legs, a strap
    bound to the wrong side)."""
    pred = np.empty_like(co_rest)
    for name in set(dom):
        idx = np.where(dom == name)[0]
        if not name:
            pred[idx] = co_rest[idx]
            continue
        pb = arm.pose.bones[name]
        M = np.array(arm.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted() @ arm.matrix_world.inverted())
        pred[idx] = co_rest[idx] @ M[:3, :3].T + M[:3, 3]
    dev = np.linalg.norm(co_pose - pred, axis=1)
    bad = dev > 0.08
    groups = {}
    for n in dom[bad]:
        k = n.split(":")[-1]
        groups[k] = groups.get(k, 0) + 1
    top = sorted(groups.items(), key=lambda kv: -kv[1])[:5]
    return {"p95_cm": round(float(np.percentile(dev, 95)) * 100, 1), "max_cm": round(float(dev.max()) * 100, 1),
            "verts_over_8cm": int(bad.sum()), "worst_groups": top}


def edge_strain(mesh, co_rest, co_pose, dom):
    """Per-vertex worst edge strain |ln(len_pose/len_rest)| over incident edges.
    ln 2 (0.69) = an edge doubled or halved: that is a tear or a collapse."""
    me = mesh.data
    e = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", e)
    e = e.reshape(-1, 2)
    l0 = np.linalg.norm(co_rest[e[:, 0]] - co_rest[e[:, 1]], axis=1)
    l1 = np.linalg.norm(co_pose[e[:, 0]] - co_pose[e[:, 1]], axis=1)
    ok = l0 > 1e-6
    s = np.zeros(len(e))
    s[ok] = np.abs(np.log(np.maximum(l1[ok], 1e-9) / l0[ok]))
    v = np.zeros(len(co_rest))
    np.maximum.at(v, e[:, 0], s)
    np.maximum.at(v, e[:, 1], s)
    bad = s > math.log(1.5)
    groups = {}
    for n in dom[e[bad, 0]]:
        k = n.split(":")[-1]
        groups[k] = groups.get(k, 0) + 1
    rep = {"edges": int(len(e)), "over_1.5x": int(bad.sum()), "over_2x": int((s > math.log(2)).sum()),
           "max_ratio": round(float(np.exp(s.max())), 2),
           "worst_groups_1.5x": sorted(groups.items(), key=lambda kv: -kv[1])[:5]}
    return v, rep


def set_heat(mesh, strain):
    me = mesh.data
    name = "qc_strain"
    attr = me.color_attributes.get(name) or me.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    t = np.clip(strain / math.log(2.0), 0, 1)
    col = np.zeros((len(t), 4), dtype=np.float32)
    col[:, 0] = np.clip(t * 2, 0, 1)
    col[:, 1] = np.clip(2 - t * 2, 0, 1) * 0.8
    col[:, 2] = 0.08
    col[:, 3] = 1
    attr.data.foreach_set("color", col.ravel())
    me.color_attributes.active_color = attr
    me.update()


def bone_world(arm, name, tail=False):
    pb = arm.pose.bones[name]
    return arm.matrix_world @ (pb.tail if tail else pb.head)


# ---------------------------------------------------------------------------

def qc(slug, sun=False):
    reset()
    bpy.ops.import_scene.gltf(filepath=str(C.OUT / slug / "body.glb"), bone_heuristic="BLENDER", disable_bone_shape=True)
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mesh = next(o for o in bpy.data.objects if o.type == "MESH" and o.find_armature() is not None)
    m = measure(slug, arm, mesh)
    log(slug, json.dumps(m))
    cam = setup_workbench()
    tiles = []
    co = evaluated_co(mesh)
    names = {vg.index: vg.name for vg in mesh.vertex_groups}
    dom = np.array([names[max(v.groups, key=lambda g: g.weight).group] if v.groups else ""
                    for v in mesh.data.vertices])
    rhand = np.array([n.startswith("mixamorig:RightHand") for n in dom])
    co_rest = co.copy()
    # 1 front (body faces -Y in Blender), 2 back
    for name, d in (("front", (0.0, -1.0, 0.05)), ("back", (0.0, 1.0, 0.05))):
        frame_points(cam, co, d, 1.04)
        p = C.WORK / f"_t_{slug}_{name}.png"; render_to(p); tiles.append(p)
    # 3 head close-up, 3/4 front: everything above the neck joint, near the axis
    neck = bone_world(arm, "mixamorig:Neck")
    sel = (co[:, 2] > neck.z) & (np.abs(co[:, 0] - neck.x) < 0.24)
    frame_points(cam, co[sel], (0.55, -1.0, 0.12), 1.15)
    p = C.WORK / f"_t_{slug}_head.png"; render_to(p); tiles.append(p)
    # 4 right hand from above (T-pose, palm down)
    frame_points(cam, co[rhand], (0.0, -0.35, 1.0), 1.2)
    p = C.WORK / f"_t_{slug}_hand.png"; render_to(p); tiles.append(p)
    compose(tiles, C.QC / f"{slug}_rest.png")

    # --- stress poses from real clips ---------------------------------------
    ref = json.loads((C.WORK / "xbot_ref.json").read_text())
    ratio = m["hips_m"] / (ref["hips"] - ref["floor"])
    tiles = []
    heat = []
    poses = {}
    for key in ("guard", "slash", "death"):
        path, when = C.QC_CLIPS[key]
        xarm = load_clip(path)
        a, b = (int(x) for x in xarm.animation_data.action.frame_range)
        if key == "slash":
            # "middle of the slash" = the frame where the sword hand moves fastest
            prev, best = None, (0.0, (a + b) // 2)
            for fr in range(a, b + 1):
                bpy.context.scene.frame_set(fr)
                h = bone_world(xarm, "mixamorig:RightHand")
                if prev is not None and (h - prev).length > best[0]:
                    best = ((h - prev).length, fr)
                prev = h
            f = best[1]
        else:
            f = (a + b) // 2 if when == "mid" else b
        apply_pose(arm, xarm, f, ratio)
        co = evaluated_co(mesh)
        lo, hi = co.min(0), co.max(0)
        strain, srep = edge_strain(mesh, co_rest, co, dom)
        poses[key] = {"frame": f, "frames": [a, b], "bbox_min": lo.round(3).tolist(), "bbox_max": hi.round(3).tolist(),
                      "stretch": stretch_report(arm, co_rest, co, dom), "edge_strain": srep}
        d = {"guard": (0.45, -1.0, 0.2), "slash": (0.75, -1.0, 0.25), "death": (0.6, -0.6, 1.0)}[key]
        frame_points(cam, co, d, 1.05)
        p = C.WORK / f"_t_{slug}_{key}.png"; render_to(p); tiles.append(p)
        # heat map of the same view: green = edges keep length, red = >= 2x / <= 0.5x
        set_heat(mesh, strain)
        sh = bpy.context.scene.display.shading
        sh.color_type = "VERTEX"
        hp_ = C.WORK / f"_t_{slug}_{key}_heat.png"; render_to(hp_); heat.append(hp_)
        if key == "guard":
            frame_points(cam, co, (-0.45, 1.0, 0.2), 1.05)
            hb = C.WORK / f"_t_{slug}_{key}_heatback.png"; render_to(hb)
        sh.color_type = "TEXTURE"
        if key == "guard":
            # right hand close-up in the guard pose: does the grip curl?
            # Look at the knuckles: from where the fingers point, a little
            # outboard of the body and from above.
            hand = bone_world(arm, "mixamorig:RightHand")
            knuck = bone_world(arm, "mixamorig:RightHandIndex1")
            chest = bone_world(arm, "mixamorig:Spine2")
            out = hand - chest
            out.z = 0
            d = (knuck - hand).normalized() + out.normalized() * 0.6 + Vector((0, 0, 0.4))
            frame_points(cam, co[rhand], d, 1.5)
            hp = C.WORK / f"_t_{slug}_guardhand.png"; render_to(hp)
        bpy.data.objects.remove(xarm, do_unlink=True)
        for act in list(bpy.data.actions):
            if act.users == 0:
                bpy.data.actions.remove(act)
    tiles.append(hp)
    compose(tiles, C.QC / f"{slug}_pose.png")
    heat.append(hb)
    compose(heat, C.QC / f"{slug}_heat.png")
    m["poses"] = poses
    m["hips_ratio_vs_xbot"] = round(ratio, 4)
    clear_pose(arm)

    if sun:
        render_sun(slug, arm, mesh)
    (C.WORK / f"{slug}_qc.json").write_text(json.dumps(m, indent=1))
    log(f"{slug}: sheets written")


def render_sun(slug, arm, mesh):
    """EEVEE, one hard sun from front-left-above: with vs without normal map."""
    sc = bpy.context.scene
    try:
        sc.render.engine = "BLENDER_EEVEE"
    except TypeError:
        sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.render.resolution_x, sc.render.resolution_y = TILE, TILE
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.5
    sun.data.angle = math.radians(1.0)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
    sc.collection.objects.link(sun)
    w = sc.world
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.42, 0.45, 0.5, 1)
    bg.inputs[1].default_value = 0.35
    cam = sc.camera
    head = bone_world(arm, "mixamorig:Head")
    frame(cam, Vector((0, 0, head.z - 0.35)), 0.95, (0.35, -1.0, 0.1), lens=50)
    mat = mesh.data.materials[0]
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    p1 = C.WORK / f"_t_{slug}_sun_n.png"; render_to(p1)
    links = [l for l in nt.links if l.to_node == bsdf and l.to_socket.name == "Normal"]
    for l in links:
        nt.links.remove(l)
    p2 = C.WORK / f"_t_{slug}_sun_flat.png"; render_to(p2)
    ims = []
    for p in (p1, p2):
        im = bpy.data.images.load(str(p))
        ims.append(np.array(im.pixels[:], dtype=np.float32).reshape(TILE, TILE, 4))
    sheet = np.concatenate(ims, axis=1)
    sheet[:, TILE - 1:TILE + 1, :3] = 0
    img = bpy.data.images.new("sun", TILE * 2, TILE, alpha=True)
    img.pixels[:] = sheet.ravel()
    img.filepath_raw = str(C.QC / f"{slug}_sun.png")
    img.file_format = "PNG"
    img.save()
    log(f"{slug}: sun sheet (left: normal map on, right: off)")


def main():
    args = C.script_args(sys.argv)
    sun = "--sun" in args
    slugs = [a for a in args if not a.startswith("--")] or C.SLUGS
    C.QC.mkdir(parents=True, exist_ok=True)
    for s in slugs:
        if not (C.OUT / s / "body.glb").exists():
            log(f"{s}: no body.glb, skipped")
            continue
        qc(s, sun)
    print("QC_BODIES_DONE", flush=True)


main()
