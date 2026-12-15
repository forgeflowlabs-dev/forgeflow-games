"""Verify the shared clips on a real game body, with three.js semantics (Blender headless).

  blender --background --python tools/cast/verify_clips.py -- <slug> [--writer] [--transfer]
  python tools/cast/compose_sheets.py verify_<slug>

What it does, per test pose (clip, time):
  1. Reads assets/cast/<slug>/body.glb's node rest TRS and assets/cast/clips/<clip>.glb's
     tracks as plain glTF (this script's own parser, not an importer), and evaluates the
     pose EXACTLY as three.js does: each bone's local TRS = the body's rest TRS with the
     clip's rotation replacing it, and Hips' translation replaced by the clip's
     translation x (body hips height / hips_ref_height_m). World = parent x local.
  2. Imports body.glb with Blender's glTF importer (real mesh, real skin, real texture),
     drives every bone to that glTF world pose, and renders it (Workbench, texture colour,
     176x224 cell). A red bar is the sword axis of the right fist (axis taken from the
     X Bot's knuckle line in the hand's own frame, so it works on the 33/41-bone bodies).
  3. Measures the skinned mesh: lowest vertex (soles on the ground?), highest vertex
     (lying down?), hips height.
--writer   : also rebuilds the X Bot from each clip GLB (+ root motion / root yaw added back)
             and compares every joint with the source FBX, frame by frame.
--transfer : also compares limb-segment directions of the body against the X Bot.
Writes tools/cast/_work/cells/verify_<slug>/ (cells + meta.json) and _work/verify_<slug>.json.
"""
import bpy, sys, os, json, math, struct
from pathlib import Path
from mathutils import Matrix, Vector, Quaternion

HERE = Path(__file__).resolve().parent
GAME = HERE.parent.parent
CLIPS = GAME / "assets" / "cast" / "clips"
BODIES = GAME / "assets" / "cast"
ROOT = Path(r"F:\games\forgeflow-games-assets\_downloaded\mixamo\animations")
P = "mixamorig:"
RES = (176, 224)

# (clip, time) -- time: seconds, or "strike", "end", "mid", ("frac", f)
TESTS = [
    ("ss_attack_r2l", "strike", "S&S cut R->L @strike"),
    ("ss_attack_overhead", "strike", "S&S overhead @strike"),
    ("gs_attack_r2l", "strike", "2H cut R->L @strike"),
    ("ax_attack_downward", "strike", "1H chop @strike"),
    ("ss_block_hold", "mid", "S&S block hold"),
    ("ss_strafe_left", ("frac", 0.25), "S&S strafe L mid-step"),
    ("ss_death_back", "end", "death back: LAST frame"),
    ("ss_death_fwd", "end", "death fwd: LAST frame"),
]
WRITER_CLIPS = ["ss_attack_r2l", "ss_walk_fwd", "ss_turn_left", "ss_death_back", "gs_attack_spin",
                "ax_combo_2", "injured_walk", "roll_fwd", "ss_block_hold", "gs_strafe_right_fast"]


# ---------------------------------------------------------------------------
# minimal glTF reader / evaluator (three.js semantics)
# ---------------------------------------------------------------------------

def read_glb(path):
    b = Path(path).read_bytes()
    jl = struct.unpack_from("<I", b, 12)[0]
    js = json.loads(b[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack_from("<I", b, off)[0]
    return js, b[off + 8: off + 8 + bl]


def accessor(js, binb, i):
    a = js["accessors"][i]
    v = js["bufferViews"][a["bufferView"]]
    if "uri" in js["buffers"][v.get("buffer", 0)]:
        raise ValueError("external buffers not supported")
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    fmt = {5126: "f", 5122: "h", 5123: "H", 5120: "b", 5121: "B", 5125: "I"}[a["componentType"]]
    size = struct.calcsize(fmt)
    stride = v.get("byteStride", size * ncomp)
    base = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    out = []
    for k in range(a["count"]):
        vals = struct.unpack_from("<%d%s" % (ncomp, fmt), binb, base + k * stride)
        if a.get("normalized"):
            div = {"h": 32767.0, "b": 127.0, "H": 65535.0, "B": 255.0}[fmt]
            vals = tuple(max(-1.0, x / div) for x in vals)
        out.append(vals)
    return out


class Clip:
    def __init__(self, path):
        js, binb = read_glb(path)
        self.nodes = js["nodes"]
        an = js["animations"][0]
        self.tracks = {}
        self.duration = 0.0
        for ch in an["channels"]:
            s = an["samplers"][ch["sampler"]]
            t = [x[0] for x in accessor(js, binb, s["input"])]
            v = accessor(js, binb, s["output"])
            nm = self.nodes[ch["target"]["node"]]["name"]
            self.tracks[(nm, ch["target"]["path"])] = (t, v)
            self.duration = max(self.duration, t[-1])

    def sample(self, nm, path, t):
        tr = self.tracks.get((nm, path))
        if tr is None:
            return None
        ts, vs = tr
        if t <= ts[0]:
            k0 = k1 = 0
            u = 0.0
        elif t >= ts[-1]:
            k0 = k1 = len(ts) - 1
            u = 0.0
        else:
            k1 = next(i for i, x in enumerate(ts) if x >= t)
            k0 = k1 - 1
            u = (t - ts[k0]) / (ts[k1] - ts[k0])
        if path == "rotation":
            a = Quaternion((vs[k0][3], vs[k0][0], vs[k0][1], vs[k0][2])).normalized()
            b = Quaternion((vs[k1][3], vs[k1][0], vs[k1][1], vs[k1][2])).normalized()
            return a.slerp(b, u)
        a, b = Vector(vs[k0]), Vector(vs[k1])
        return a.lerp(b, u)


def rest_tree(nodes):
    """name -> (parent name, rest rot, rest pos) from glTF nodes."""
    par = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            par[c] = i
    out = {}
    for i, n in enumerate(nodes):
        r = n.get("rotation", [0, 0, 0, 1])
        t = n.get("translation", [0, 0, 0])
        if "matrix" in n:
            raise ValueError("matrix nodes not supported")
        out[n.get("name", str(i))] = (nodes[par[i]].get("name") if i in par else None,
                                      Quaternion((r[3], r[0], r[1], r[2])), Vector(t))
    return out


def world_pose(tree, clip, t, hips_scale):
    """three.js: local = rest with clip rotation (all bones) / hips translation replaced."""
    W = {}

    def solve(nm):
        if nm in W:
            return W[nm]
        pn, r, p = tree[nm]
        q = clip.sample(nm, "rotation", t) if clip else None
        if q is not None:
            r = q
        if clip and nm == P + "Hips":
            tp = clip.sample(nm, "translation", t)
            if tp is not None:
                p = tp * hips_scale
        if pn is None:
            W[nm] = (r.copy(), p.copy())
        else:
            pr, pp = solve(pn)
            W[nm] = (pr @ r, pp + pr @ p)
        return W[nm]
    for nm in tree:
        solve(nm)
    return W


def m4(q, p):
    M = q.to_matrix().to_4x4()
    M.translation = p
    return M


# glTF Y-up -> Blender Z-up: (x, y, z) -> (x, -z, y)
CONV = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


# ---------------------------------------------------------------------------

def setup_render():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x, sc.render.resolution_y = RES
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "TEXTURE"
    sc.display.shading.show_shadows = True
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.mesh.primitive_plane_add(size=40)
    gp = bpy.context.active_object
    gp.name = "ground"
    mat = bpy.data.materials.new("sand")
    mat.diffuse_color = (0.55, 0.48, 0.38, 1)
    gp.data.materials.append(mat)
    bpy.ops.mesh.primitive_cube_add(size=1)
    blade = bpy.context.active_object
    blade.name = "blade"
    bm = bpy.data.materials.new("blade")
    bm.diffuse_color = (0.85, 0.08, 0.05, 1)
    blade.data.materials.append(bm)
    blade.dimensions = (0.03, 0.03, 0.80)
    bpy.ops.object.transform_apply(scale=True)
    cd = bpy.data.cameras.new("cam")
    cd.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam, blade


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    slug = next(a for a in args if not a.startswith("--"))
    body_path = BODIES / slug / "body.glb"
    man = json.loads((CLIPS / "manifest.json").read_text())
    bodies = json.loads((BODIES / "bodies.json").read_text())
    hips_ref = man["hips_ref_height_m"]
    bjs, _ = read_glb(body_path)
    tree = rest_tree(bjs["nodes"])
    body_hips = tree[P + "Hips"][2].y
    hips_scale = body_hips / hips_ref
    report = {"body": slug, "body_hips_m": round(body_hips, 4), "hips_scale": round(hips_scale, 4),
              "bones_in_body": sum(1 for k in tree if k.startswith(P)), "tests": []}

    bpy.ops.wm.read_factory_settings(use_empty=True)
    cam, blade = setup_render()
    sc = bpy.context.scene
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(body_path))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE" and o not in before)
    # the importer also adds an "Icosphere" bone-shape mesh: take the skinned one
    mesh = max((o for o in bpy.data.objects if o.type == "MESH" and o not in before),
               key=lambda o: (any(m.type == "ARMATURE" for m in o.modifiers), len(o.data.vertices)))
    AW = arm.matrix_world.copy()
    AWi = AW.inverted()
    # per-bone constant offset between the glTF joint frame and Blender's imported bone
    Wrest = world_pose(tree, None, 0, 1)
    off = {}
    for b in arm.data.bones:
        if b.name in Wrest:
            q, p = Wrest[b.name]
            off[b.name] = (CONV @ m4(q, p)).inverted() @ (AW @ b.matrix_local)
    order = [b.name for b in arm.data.bones if b.name in off]   # parents first

    # sword axis in the hand's own frame, from the X Bot rest carried by every clip GLB
    xb = rest_tree(read_glb(CLIPS / "ss_guard_idle.glb")[0]["nodes"])
    i1, p1, m1 = (xb[P + "RightHand" + k][2] for k in ("Index1", "Pinky1", "Middle1"))
    axis_local = (i1 - p1).normalized()
    grip_local = m1 * 0.5

    def pose_to(W):
        target = {}
        for nm in order:
            q, p = W[nm]
            target[nm] = AWi @ (CONV @ m4(q, p)) @ off[nm]
        for nm in order:
            b = arm.data.bones[nm]
            pb = arm.pose.bones[nm]
            if b.parent and b.parent.name in target:
                ppose = target[b.parent.name]
                base = ppose @ (b.parent.matrix_local.inverted() @ b.matrix_local)
            else:
                base = b.matrix_local
            pb.matrix_basis = base.inverted() @ target[nm]
        bpy.context.view_layer.update()

    def mesh_extent():
        dg = bpy.context.evaluated_depsgraph_get()
        ev = mesh.evaluated_get(dg)
        me = ev.to_mesh()
        mw = ev.matrix_world
        zs = [(mw @ v.co).z for v in me.vertices]
        ev.to_mesh_clear()
        return min(zs), max(zs)

    tests = TESTS
    group = f"verify_{slug}"
    if "--all" in args:
        # one key pose of EVERY shipped clip: strike frame, else the last frame of a
        # one-shot (its real end pose), else mid-loop
        tests = []
        for cname in sorted(man["clips"]):
            r = man["clips"][cname]
            when = "strike" if r.get("strike") else ("mid" if r["loop"] else "end")
            tests.append((cname, when, f"{cname} @{when}"))
        group = f"verify_all_{slug}"
    out_dir = HERE / "_work" / "cells" / group
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = []
    stature = bodies["bodies"].get(slug, {}).get("stature_m", 1.8)
    for idx, (cname, when, label) in enumerate(tests):
        rec = man["clips"][cname]
        clip = Clip(CLIPS / f"{cname}.glb")
        if when == "strike":
            t = rec["strike"]["strike_t"]
        elif when == "end":
            t = clip.duration
        elif when == "mid":
            t = clip.duration * 0.5
        elif isinstance(when, tuple):
            t = clip.duration * when[1]
        else:
            t = float(when)
        W = world_pose(tree, clip, t, hips_scale)
        pose_to(W)
        lo, hi = mesh_extent()
        hq, hp = W[P + "Hips"]
        # blade
        rq, rp = W[P + "RightHand"]
        grip = rp + rq @ grip_local
        ax = rq @ axis_local
        bw = CONV @ m4(ax.to_track_quat("Z", "Y"), grip + ax * 0.40)
        blade.matrix_world = bw
        # camera: 3/4 front-right of a fighter facing glTF +Z (Blender -Y), centred on the hips
        hb = CONV @ hp
        tgt = Vector((hb.x, hb.y, max(0.55, min(hb.z, 1.0)) * stature / 1.8))
        eye = tgt + Vector((-2.4, -3.6, 0.9 if when == "end" else 0.55))
        cam.location = eye
        cam.rotation_euler = (tgt - eye).to_track_quat("-Z", "Y").to_euler()
        cam.data.ortho_scale = 1.3 * stature
        sc.render.filepath = str(out_dir / f"{idx:02d}_0.png")
        bpy.ops.render.render(write_still=True)
        tr = {"clip": cname, "t": round(t, 3), "label": label, "mesh_min_z_m": round(lo, 3),
              "mesh_max_z_m": round(hi, 3), "hips_z_m": round(hp.y, 3)}
        if when == "strike":
            tip = grip + ax * 0.8
            tr["tip_fwd_left_up_m"] = [round(tip.z - hp.z, 2), round(tip.x - hp.x, 2), round(tip.y - hp.y, 2)]
        report["tests"].append(tr)
        meta.append({"idx": idx, "pack": "verify", "name": label if group.startswith("verify_all") else f"{label}  ({cname} t={t:.2f}s)",
                     "frames": [0], "fps": 30,
                     "info": f"mesh z {lo:+.3f}..{hi:.2f} m, hips {hp.y:.2f} m"})
        print("VERIFY", slug, json.dumps(tr), flush=True)
    (out_dir / "meta.json").write_text(json.dumps(meta, indent=1))

    if "--all" in args:
        report = {"body": slug, "all_clips": report["tests"]}
        (HERE / "_work" / f"verify_all_{slug}.json").write_text(json.dumps(report, indent=1))
        print("VERIFY_DONE", slug, flush=True)
        return
    if "--transfer" in args:
        report["transfer"] = transfer_check(tree, hips_scale, hips_ref)
    if "--writer" in args:
        report["writer"] = writer_check()
    (HERE / "_work" / f"verify_{slug}.json").write_text(json.dumps(report, indent=1))
    print("VERIFY_DONE", slug, flush=True)


SEGS = [("LeftArm", "LeftForeArm"), ("LeftForeArm", "LeftHand"), ("RightArm", "RightForeArm"),
        ("RightForeArm", "RightHand"), ("LeftUpLeg", "LeftLeg"), ("LeftLeg", "LeftFoot"),
        ("RightUpLeg", "RightLeg"), ("RightLeg", "RightFoot"), ("Spine", "Spine2"), ("Spine2", "Head"),
        ("LeftFoot", "LeftToeBase"), ("RightFoot", "RightToeBase")]


def transfer_check(tree, hips_scale, hips_ref):
    """Limb directions of the body vs the X Bot, both driven by the same clip GLB."""
    out = {}
    for cname in ("ss_attack_r2l", "gs_attack_spin", "ss_death_fwd", "ax_combo_2"):
        clip = Clip(CLIPS / f"{cname}.glb")
        xb = rest_tree(read_glb(CLIPS / f"{cname}.glb")[0]["nodes"])
        worst = 0.0
        seg = {}
        t = 0.0
        while t <= clip.duration + 1e-6:
            Wb = world_pose(tree, clip, t, hips_scale)
            Wx = world_pose(xb, clip, t, 1.0)
            for a, b in SEGS:
                a, b = P + a, P + b
                if a in Wb and b in Wb:
                    da = Wb[b][1] - Wb[a][1]
                    dx = Wx[b][1] - Wx[a][1]
                    e = math.degrees(da.angle(dx, 0))
                    worst = max(worst, e)
                    k = a[len(P):] + ">" + b[len(P):]
                    seg[k] = max(seg.get(k, 0), e)
            t += 1 / 30
        out[cname] = {"max_deg": round(worst, 2), "per_segment_max_deg": {k: round(v, 1) for k, v in sorted(seg.items(), key=lambda x: -x[1])}}
        print("TRANSFER", cname, out[cname], flush=True)
    return out


def writer_check():
    """Clip GLB (+ root motion/yaw added back) vs the source FBX, every joint, every frame."""
    man = json.loads((CLIPS / "manifest.json").read_text())
    res = {}
    for cname in WRITER_CLIPS:
        rec = man["clips"][cname]
        clip = Clip(CLIPS / f"{cname}.glb")
        xb = rest_tree(read_glb(CLIPS / f"{cname}.glb")[0]["nodes"])
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.fbx(filepath=str(ROOT / rec["source"]["pack"] / rec["source"]["file"]))
        sc = bpy.context.scene
        arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        f0 = arm.animation_data.action.frame_range[0]
        sfps = rec["source"]["fps"]
        t0 = rec["source"]["trim_s"][0]
        rm = rec["root_motion"]["xz_m"] if rec["root_motion"]["applied"] else None
        ry = rec["root_yaw"]["rad"] if rec.get("root_yaw") else None
        worst = (0.0, None, None)
        for k in range(rec["frames"]):
            t = k / 30
            fr = f0 + (t0 + t) * sfps
            fi = int(math.floor(fr))
            sc.frame_set(fi, subframe=fr - fi)
            W = world_pose(xb, clip, t, 1.0)
            yaw = ry[k] if ry else 0.0
            qy = Quaternion((0, 1, 0), yaw)
            dx, dz = (rm[k] if rm else (0.0, 0.0))
            for nm in W:
                if not nm.startswith(P):
                    continue
                p = qy @ W[nm][1] + Vector((dx, 0, dz))     # world = Translate(rm) * RotY(yaw) * clip
                s = arm.matrix_world @ arm.pose.bones[nm].head
                s = Vector((s.x, s.z, -s.y))
                e = (p - s).length
                if e > worst[0]:
                    worst = (e, nm, round(t, 3))
        res[cname] = {"max_joint_err_m": round(worst[0], 4), "bone": worst[1], "t": worst[2],
                      "loop_close_fix_deg": rec["loop_close_fix_deg"]}
        print("WRITER", cname, json.dumps(res[cname]), flush=True)
    return res


if __name__ == "__main__":
    main()
