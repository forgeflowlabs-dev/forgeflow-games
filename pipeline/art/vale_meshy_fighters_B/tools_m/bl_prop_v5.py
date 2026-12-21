"""VALE v5 route A (2026-12-17): Meshy multi-image body (empty hands) + SEPARATE Meshy props, gripped / strapped and
made rigid on a bone -> meshy/<fid>_v5a/rigged.glb, which bl_build.py builds with the fighter's v3 / v3x weapon method.
Generalised from bl_prop_a.py (Dunsom's lamp-staff).

usage: blender -b -P bl_prop_v5.py -- <ardit|lisvel>

grip prop (Ardit spear, right hand; Lisvel bow, left hand):
  1. forearm + hand twisted (50/50) so the knuckle row points as close to UP as it can, wrist deviation toward up
  2. the grip section of the prop slimmed to R_GRIP (fingers must be able to close round it), the rest keeps its shape
  3. handle placed at the palm crease, each finger closed JOINT BY JOINT onto it (2 mm skin gap; stop on penetration),
     thumb laid along the shaft; baked into the rest pose
  4. prop: long axis -> the knuckle-row axis, turned about it (bow: limbs bulge FORWARD, string behind the fist), grip
     point on the handle; 100 % on the hand bone, own material (prop_*), joined
strap prop (Ardit pavise, left forearm): upright, face out to the side canted toward the front, inner face a few cm
  outside the forearm / fist skin, bottom near the floor; 100 % on the forearm bone; the left hand closed to a fist.
report: meshy/<fid>_v5a/prop_attach_report.json + rest-pose renders shots/_v5_<fid>_grip_*.png
"""
import json, math, os, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

FID = sys.argv[sys.argv.index("--") + 1]
PILOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MESHY = os.path.join(PILOT, "meshy")
OUTD = os.path.join(MESHY, FID + "_v5a"); os.makedirs(OUTD, exist_ok=True)   # fighters_B: meshy/<fid>/ (no v4 subfolder)
GAP = 0.002
# 2026-12-18 Ilsheta: her A-pose arm needs 60 deg (at 32 the pole sat 38.5 deg off vertical, through her coat)
WRIST_DEV = float(os.environ.get("WRIST_DEV", "60" if FID == "ilsheta" else "32"))
CFG = {
    # Ardit: v3_weapons scales the body so its top is 2.15 m; spear tip 2.62 / butt 0.22 at rest (v3_weapons constants,
    # so its _shorten_spear is a no-op); pavise about chest high (owner: shield "not huge")
    "ardit": {"scale": ("top", 2.15),
              "grip": {"side": "Right", "prop": "ardit_spear", "mat": "prop_spear", "len": 2.62 - 0.22, "butt_z": 0.22,
                       "r": 0.012, "slim": (0.03, 0.80), "turn": None},
              "strap": {"side": "Left", "prop": "ardit_pavise", "mat": "prop_pavise", "height": 1.20, "bottom_z": 0.16,
                        "cant_deg": 40, "gap": 0.03}},
    # Lisvel: v3x scales the head bone to 1.72 m; bow 1.45 m, gripped at its middle, lowest tip >= 0.20 m (v3x min_z)
    "lisvel": {"scale": ("head", 1.72),
               "grip": {"side": "Left", "prop": "lisvel_bow", "mat": "prop_bow", "len": 1.45, "grip_frac": 0.5,
                        "r": 0.013, "slim_win": 0.07, "turn": "bulge_forward"}},
    # fighters_B (2026-12-17). Sukri: thin crook staff, right hand, glass cup hanging from the hook turned OUTWARD (-X);
    # body scaled so its top (hood) sits at 1.55 m (old Sukri 1.47 m top); staff 1.80 m, butt 8 cm off the floor
    "sukri": {"scale": ("top", float(os.environ.get("TOP_Z", "1.55"))),
              "grip": {"side": "Right", "prop": "sukri_staff", "mat": "prop_staff", "len": float(os.environ.get("PROP_LEN", "1.80")),
                       "butt_z": float(os.environ.get("BUTT_Z", "0.08")), "r": 0.013, "slim": (0.03, 0.66), "turn": "bulge_out",
                       "head": "up"}},
    # Marund (2026-12-18): stonemason's maul, right hand, carried head-UP beside him; body top (dome finial) at 2.10 m
    # (old Marund top 2.21 m); maul 1.30 m, butt 0.78 m off the floor so the grip sits near the lower end of the handle
    # and the granite head stands level with his dome; turn None = the head's long axis (PCA mid axis) -> forward
    "marund": {"scale": ("top", float(os.environ.get("TOP_Z", "2.10"))),
               "grip": {"side": "Right", "prop": "marund_maul", "mat": "prop_maul", "len": float(os.environ.get("PROP_LEN", "1.30")),
                        "butt_z": float(os.environ.get("BUTT_Z", "0.78")), "r": 0.018, "slim": (0.03, 0.72), "turn": None,
                        "head": "up"}},
    # Ilsheta (2026-12-18): lamplighter's pole, right hand, the lantern hanging from the bracket turned OUTWARD (-X) like
    # Sukri's cup; body top (glass chimney) at 1.90 m; pole about her height (1.78 m), butt 6 cm off the floor
    "ilsheta": {"scale": ("top", float(os.environ.get("TOP_Z", "1.90"))),
                "grip": {"side": "Right", "prop": "ilsheta_pole", "mat": "prop_pole", "len": float(os.environ.get("PROP_LEN", "1.78")),
                         "butt_z": float(os.environ.get("BUTT_Z", "0.06")), "r": 0.013, "slim": (0.03, 0.70), "turn": "bulge_out",
                         "head": "up", "thumb_oppose": True}},   # 2026-12-18: at 25/35/25 her thumb stopped 2.6 cm off the shaft
}[FID]
REP = {"fighter": FID}


def log(*a):
    print("[propv5]", *a, flush=True)


def load(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.context.scene.objects if o not in before]


bpy.ops.wm.read_factory_settings(use_empty=True)
na = load(os.path.join(MESHY, FID, "rigged.glb"))
tgt = next(o for o in na if o.type == "ARMATURE"); body = next(o for o in na if o.type == "MESH")
wm = tgt.matrix_world; bn = tgt.data.bones; mw = body.matrix_world
Pb = np.array([(mw @ v.co)[:] for v in body.data.vertices])
if CFG["scale"][0] == "top":
    s_seg = CFG["scale"][1] / float(Pb[:, 2].max())
else:
    s_seg = CFG["scale"][1] / (wm @ bn["mixamorig:Head"].head_local).z
REP["segment_scale"] = round(s_seg, 4); REP["body_verts"] = len(Pb)
REP["body_height_pre_m"] = round(float(Pb[:, 2].max() - Pb[:, 2].min()), 3)
log("body verts %d, segment scale %.4f" % (len(Pb), s_seg))

bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE")
for pb in tgt.pose.bones:
    pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0)
bpy.context.view_layer.update()
up = Vector((0, 0, 1)); FWD = Vector((0, -1, 0))
FING = ("Index", "Middle", "Ring", "Pinky")


def wpos(name, tail=False):
    pb = tgt.pose.bones[name]
    return wm @ (pb.tail if tail else pb.head)


def chains_of(S):
    # 2026-12-18 (Marund): Meshy can rig a hand with only Thumb + Middle + Pinky chains (index+middle and ring+pinky
    # are skinned to two chains); absent fingers are left out (FP = the present ones, index side first)
    return {f: [f"mixamorig:{S}Hand{f}{i}" for i in (1, 2, 3, 4) if f"mixamorig:{S}Hand{f}{i}" in bn] for f in FING + ("Thumb",)
            if f"mixamorig:{S}Hand{f}1" in bn}


def turn_about(pb, axis_w, ang, pivot_w):
    R = Matrix.Rotation(ang, 4, (wm.to_3x3().inverted() @ axis_w).normalized())
    pv = wm.inverted() @ pivot_w
    pb.matrix = Matrix.Translation(pv) @ R @ Matrix.Translation(-pv) @ pb.matrix
    bpy.context.view_layer.update()


def import_prop(name):
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    objs = load(os.path.join(MESHY, name, "prop.glb"))
    meshes = [o for o in objs if o.type == "MESH"]
    for o in meshes:
        o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4); o.parent = None
    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in meshes: o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]; bpy.ops.object.join()
    p = bpy.context.view_layer.objects.active if len(meshes) > 1 else meshes[0]
    for o in objs:
        if o.name in bpy.data.objects and o is not p and o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    V = np.array([v.co[:] for v in p.data.vertices]); c0 = V.mean(axis=0)
    w, E = np.linalg.eigh(np.cov((V - c0).T)); E = E[:, ::-1]      # columns: long, mid, thin
    if np.linalg.det(E) < 0: E[:, 2] *= -1
    p.data.transform(Matrix.Translation((-c0[0], -c0[1], -c0[2])))
    R = Matrix([list(E[:, 0]), list(E[:, 1]), list(E[:, 2])])        # world -> (long, mid, thin)
    p.data.transform(Matrix([[R[1][0], R[1][1], R[1][2], 0], [R[2][0], R[2][1], R[2][2], 0], [R[0][0], R[0][1], R[0][2], 0], [0, 0, 0, 1]]))
    p.data.update()   # native frame now: z = long, x = mid, y = thin
    V = np.array([v.co[:] for v in p.data.vertices])
    return p, V


def surface(me):
    bm = bmesh.new(); bm.from_mesh(me)
    r = {"tris": sum(len(f.verts) - 2 for f in bm.faces), "open_edges": sum(1 for e in bm.edges if len(e.link_faces) == 1),
         "nonmanifold_edges": sum(1 for e in bm.edges if len(e.link_faces) > 2)}
    bm.free(); return r


def finish_prop(p, mat, bone):
    for m in p.data.materials:
        if m: m.name = mat
    if not p.data.materials:
        p.data.materials.append(bpy.data.materials.new(mat))
    vg = p.vertex_groups.new(name=bone); vg.add(list(range(len(p.data.vertices))), 1.0, "REPLACE")


# ================================================================ grip prop
G = CFG["grip"]; S = G["side"]; sg_side = -1 if S == "Right" else 1      # the side's outward X sign
chains = chains_of(S)
FP = [f for f in FING if f in chains]
REP["fingers_present"] = FP + (["Thumb"] if "Thumb" in chains else [])
fpb = tgt.pose.bones[f"mixamorig:{S}ForeArm"]; hpb = tgt.pose.bones[f"mixamorig:{S}Hand"]


def krow():
    bpy.context.view_layer.update()
    return (wpos(chains[FP[0]][0]) - wpos(chains[FP[-1]][0])).normalized()


fdir0 = (wpos(f"mixamorig:{S}ForeArm", tail=True) - wpos(f"mixamorig:{S}ForeArm")).normalized()
k0 = krow(); SIGNROW = 1
if k0.dot(up) < 0:
    k0 = -k0; SIGNROW = -1
tgt_dir = (up - fdir0 * up.dot(fdir0)).normalized()
kp = (k0 - fdir0 * k0.dot(fdir0)).normalized()
tw = math.atan2(fdir0.dot(kp.cross(tgt_dir)), kp.dot(tgt_dir))
hm = hpb.matrix.copy()
turn_about(fpb, fdir0, tw * 0.5, wpos(f"mixamorig:{S}ForeArm"))
hpb.matrix = hm; bpy.context.view_layer.update()
turn_about(hpb, fdir0, tw, wpos(f"mixamorig:{S}Hand"))
k1 = krow() * SIGNROW
dev_ax = k1.cross(up); dev = min(math.radians(WRIST_DEV), k1.angle(up))
if dev_ax.length > 1e-6:
    turn_about(hpb, dev_ax.normalized(), dev, wpos(f"mixamorig:{S}Hand"))
axis = krow() * SIGNROW
REP["grip"] = {"side": S, "forearm_hand_twist_deg": round(math.degrees(tw), 1), "wrist_deviation_deg": round(math.degrees(dev), 1),
               "axis_vs_vertical_deg": round(math.degrees(axis.angle(up)), 1)}
fdir = (wpos(f"mixamorig:{S}Hand", tail=True) - wpos(f"mixamorig:{S}Hand")).normalized()
k = sum((wpos(chains[f][0]) for f in FP), Vector()) / len(FP)
tips = [wpos(chains[f][-1], tail=True) for f in FP]
pn = axis.cross(fdir).normalized()
if sum((t_ - k).dot(pn) for t_ in tips) < 0:
    pn = -pn

# prop: scale, slim the grip section
prop, V = import_prop(G["prop"])
z0, z1 = V[:, 2].min(), V[:, 2].max()
# orientation of the native z: spear -> head (widest top section) up; bow: symmetric
if G["prop"].endswith("spear") or G.get("head") == "up":
    def width(sel): return float(np.ptp(V[sel][:, 0])) if sel.sum() > 3 else 0
    top = width(V[:, 2] > z1 - 0.15 * (z1 - z0)); bot = width(V[:, 2] < z0 + 0.15 * (z1 - z0))
    if bot > top:
        prop.data.transform(Matrix.Rotation(math.pi, 4, "X")); V = np.array([v.co[:] for v in prop.data.vertices]); z0, z1 = V[:, 2].min(), V[:, 2].max()
kscale = (G["len"] / s_seg) / (z1 - z0)
prop.data.transform(Matrix.Translation((0, 0, -z0))); prop.data.transform(Matrix.Scale(kscale, 4)); prop.data.update()
V = np.array([v.co[:] for v in prop.data.vertices]); L = float(V[:, 2].max())
grip_t = G.get("grip_frac", 0.5) * L if "grip_frac" in G else None


def section(t, half=0.012 / s_seg):
    sl = V[np.abs(V[:, 2] - t) < half]
    if len(sl) < 6: return None, None
    c = np.median(sl[:, :2], axis=0)
    return c, float(np.median(np.linalg.norm(sl[:, :2] - c, axis=1)))


# slim: the shaft (spear) or a window round the grip (bow) to r (pre-segment units), blended out over 4 cm
r_t = G["r"] / s_seg
fr = V[:, 2] / L
if "slim" in G:
    a_, b_ = G["slim"]; wgt = np.clip(np.minimum((fr - a_) / 0.03, (b_ - fr) / 0.03), 0, 1)
    tmid = 0.5 * (a_ + b_) * L
else:
    win = G["slim_win"] / s_seg; wgt = np.clip((win - np.abs(V[:, 2] - grip_t)) / (0.04 / s_seg), 0, 1); tmid = grip_t
r0s = []; V2 = V.copy()
for t in np.linspace(V[:, 2].min(), L, 60):
    m = (np.abs(V[:, 2] - t) < L / 120) & (wgt > 0)
    if m.sum() < 4: continue
    c, r0 = section(t, L / 120)
    if c is None or r0 <= r_t: continue
    r0s.append(r0)
    k_ = 1 - (1 - r_t / r0) * wgt[m]
    V2[m, :2] = c + (V[m, :2] - c) * k_[:, None]
prop.data.vertices.foreach_set("co", V2.astype(np.float32).ravel()); prop.data.update(); V = V2
REP["grip"]["prop_len_m"] = G["len"]; REP["grip"]["grip_radius_before_m"] = round(float(np.median(r0s)) * s_seg, 4) if r0s else None
REP["grip"]["grip_radius_m"] = G["r"]

# fingers: joint by joint onto the handle at the palm crease
bwi = body.matrix_world.inverted(); bw3 = body.matrix_world.to_3x3(); bl3 = bwi.to_3x3()
curls = {}
for f, ch in chains.items():
    pbs = [tgt.pose.bones[b] for b in ch]; base = [pb.matrix_basis.copy() for pb in pbs[:3]]
    def set_angles(angs, sg, pbs=pbs, base=base):
        for j in range(3):
            pbs[j].matrix_basis = base[j] @ Matrix.Rotation(math.radians(angs[j]) * sg, 4, "X")
    def tip(pbs=pbs):
        bpy.context.view_layer.update(); return wm @ (pbs[3].head if len(pbs) > 3 else pbs[2].tail)
    set_angles((0, 0, 0), 1); t0 = tip(); set_angles((20, 20, 20), 1); t1 = tip(); set_angles((0, 0, 0), 1)
    curls[f] = (set_angles, 1 if (t1 - t0).dot(pn) > 0 else -1)
dg = bpy.context.evaluated_depsgraph_get(); bv0 = BVHTree.FromObject(body, dg)
o_ = bwi @ (k - pn * 0.003); hit = bv0.ray_cast(o_, (bl3 @ pn).normalized(), 0.2)
palm_skin = (bw3 @ (hit[0] - o_)).length - 0.003 if hit[0] is not None else 0.02
prox = sum(bn[ch[0]].length * wm.to_scale()[0] for f, ch in chains.items() if f != "Thumb") / len(FP)
GRIP_BACK = float(os.environ.get("GRIP_BACK", "0.3333"))   # shaft depth behind the knuckle row, x the proximal phalanx
c = k - fdir * (prox * GRIP_BACK) + pn * (palm_skin + r_t + GAP)
gname = {g.index: g.name for g in body.vertex_groups}
dom = {}
for v in body.data.vertices:
    if v.groups:
        g = max(v.groups, key=lambda g: g.weight); dom.setdefault(gname[g.group], []).append(v.index)
hb = f"mixamorig:{S}Hand"


def gaps(idx):
    dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); evm = ev.to_mesh(); ds = []
    for i in idx:
        q_ = mw @ evm.vertices[i].co - c; along = q_.dot(axis)
        if abs(along) > 0.08 / s_seg: continue
        ds.append((q_ - axis * along).length - r_t)
    ev.to_mesh_clear(); return ds


pg = gaps(dom.get(hb, []))
if pg and min(pg) < GAP:
    c = c + pn * (GAP - min(pg))
digits = {}
for f, (fn, sg) in curls.items():
    ch = chains[f]; lim = tuple(G.get("thumb_lim", (25, 35, 25))) if f == "Thumb" else (95, 95, 55)   # tip joint <= 55: fused Meshy glove tips spike past it (Ardit run 1)
    angs = [0, 0, 0]; info = []
    for j in range(3):
        own = [i for b in ch[j:j + 1] + (ch[3:] if j == 2 else []) for i in dom.get(b, [])]
        dist = [i for b in ch[j:] for i in dom.get(b, [])]
        a_ok = 0; g_ok = None
        for a in range(-10, lim[j] + 1, 2):
            angs[j] = a; fn(tuple(angs), sg); bpy.context.view_layer.update()
            if any(x < 0 for x in gaps(dist)): break
            ds = gaps(own)
            if not ds:
                a_ok = a; continue
            if min(ds) < GAP: break
            a_ok, g_ok = a, min(ds)
        angs[j] = a_ok; fn(tuple(angs), sg); bpy.context.view_layer.update()
        info.append({"flex_deg": a_ok, "gap_m": None if g_ok is None else round(g_ok * s_seg, 4)})
    ds = gaps([i for b in ch for i in dom.get(b, [])])
    digits[f] = {"flex_deg": list(angs), "joints": info, "closest_gap_m": round(min(ds) * s_seg, 4) if ds else None,
                 "verts_inside_handle": sum(1 for x in ds if x < 0)}
# 2026-12-18 (Ilsheta): flexion moves her thumb ALONG the shaft (it stayed 2.6 cm off at any flex): swing the whole
# thumb at its base toward the shaft axis (opposition) until it touches, so the grip closes around the pole
if "Thumb" in chains and digits.get("Thumb", {}).get("closest_gap_m") and digits["Thumb"]["closest_gap_m"] > 0.006 and G.get("thumb_oppose"):
    tch = chains["Thumb"]; tpb = tgt.pose.bones[tch[0]]
    tv = [i for b in tch for i in dom.get(b, [])]
    j0 = wpos(tch[0]); tip = wpos(tch[-1], tail=True)
    q_ = tip - c; on = c + axis * q_.dot(axis)
    rax = (tip - j0).cross(on - j0)
    done = 0
    if rax.length > 1e-6:
        rax.normalize()
        for step in range(1, 31):
            turn_about(tpb, rax, math.radians(2), j0)
            ds = gaps(tv)
            if ds and (min(ds) < GAP):
                if any(x < 0 for x in ds): turn_about(tpb, rax, math.radians(-2), j0)
                done = step; break
            done = step
    ds = gaps(tv)
    digits["Thumb"]["oppose_deg"] = 2 * done
    digits["Thumb"]["closest_gap_m"] = round(min(ds) * s_seg, 4) if ds else None
    digits["Thumb"]["verts_inside_handle"] = sum(1 for x in ds if x < 0)
REP["grip"]["digits"] = digits
log("grip digits", json.dumps({f: (d["flex_deg"], d["closest_gap_m"], d["verts_inside_handle"]) for f, d in digits.items()}))

# ================================================================ strap side: close that hand to a fist
ST = CFG.get("strap")
if ST:
    chL = chains_of(ST["side"])
    for f, ch in chL.items():
        pbs = [tgt.pose.bones[b] for b in ch]
        ang = (20, 30, 20) if f == "Thumb" else (75, 90, 60)
        # sign: curl toward the palm (tips move toward the body side's palm normal = toward the thigh)
        base = [pb.matrix_basis.copy() for pb in pbs[:3]]
        t0 = wm @ pbs[-1].tail
        for j in range(3): pbs[j].matrix_basis = base[j] @ Matrix.Rotation(math.radians(20), 4, "X")
        bpy.context.view_layer.update(); t1 = wm @ pbs[-1].tail
        sgn = 1 if (t1 - t0).dot(Vector((-float(np.sign(t0.x)), 0, 0))) > 0 else -1   # flexion moves the tips in toward the thigh
        for j in range(3): pbs[j].matrix_basis = base[j] @ Matrix.Rotation(math.radians(ang[j]) * sgn, 4, "X")
    bpy.context.view_layer.update()

# bake the rest pose
bpy.ops.object.mode_set(mode="OBJECT")
mod = next(md for md in body.modifiers if md.type == "ARMATURE")
bpy.context.view_layer.objects.active = body
with bpy.context.temp_override(object=body, active_object=body, selected_objects=[body]):
    bpy.ops.object.modifier_apply(modifier=mod.name)
nm_ = body.modifiers.new("Armature", "ARMATURE"); nm_.object = tgt
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()

# place the grip prop: native z -> axis; turn about it; grip point on the handle
me = prop.data
# the handle section's centre onto the native z axis (PCA centred the mean; the bow's grip bulges off it)
cc, _ = section(grip_t if grip_t is not None else tmid)
if cc is not None:
    me.transform(Matrix.Translation((-cc[0], -cc[1], 0))); me.update()
    V = np.array([v.co[:] for v in me.vertices])
if G.get("turn") == "bulge_forward":
    # bow: the tips lie on the string side; the grip (middle) bulges away from them -> that direction goes FORWARD
    tips_xy = V[(V[:, 2] < 0.06 * L) | (V[:, 2] > 0.94 * L)][:, :2].mean(axis=0)
    mid_xy = V[np.abs(V[:, 2] - grip_t) < 0.05 * L][:, :2].mean(axis=0)
    b = mid_xy - tips_xy; ang_b = math.atan2(b[1], b[0])
elif G.get("turn") == "bulge_out":
    # crook: the hook (+ what hangs from it) sticks out of the shaft line at the top; that side goes OUTWARD
    top_xy = V[V[:, 2] > 0.80 * L][:, :2].mean(axis=0)
    sh_xy = V[(V[:, 2] > 0.30 * L) & (V[:, 2] < 0.60 * L)][:, :2].mean(axis=0)
    b = top_xy - sh_xy; ang_b = math.atan2(b[1], b[0])
else:
    ang_b = 0.0
q_ax = Vector((0, 0, 1)).rotation_difference(axis)
_tgt = Vector((-1.0 if S == "Right" else 1.0, 0, 0)) if G.get("turn") == "bulge_out" else FWD
fw_p = (_tgt - axis * _tgt.dot(axis)).normalized()
xr = q_ax @ Vector((1, 0, 0))
phi = math.atan2(axis.dot(xr.cross(fw_p)), xr.dot(fw_p))
me.transform(Matrix.Rotation(-ang_b, 4, "Z"))              # bulge -> native +X
me.transform(Matrix.Rotation(phi, 4, "Z"))                 # native +X -> forward once aligned
me.transform(q_ax.to_matrix().to_4x4())
if grip_t is None:                                         # spear: butt height fixes where the fist sits
    zb = G["butt_z"] / s_seg; tb = (zb - c.z) / axis.z; me.transform(Matrix.Translation(c + axis * tb))
    REP["grip"]["grip_from_butt_m"] = round(-tb * s_seg, 3)
else:
    me.transform(Matrix.Translation(c - axis * grip_t))
    REP["grip"]["grip_from_end_m"] = round(grip_t * s_seg, 3)
me.update()
REP["grip"]["surface"] = surface(me)
finish_prop(prop, G["mat"], hb)
props = [prop]

# ================================================================ strap prop (pavise)
if ST:
    sp, Vs = import_prop(ST["prop"])                    # native: z long (height), x mid (width), y thin (face normal)
    ks = (ST["height"] / s_seg) / float(np.ptp(Vs[:, 2]))
    sp.data.transform(Matrix.Scale(ks, 4)); sp.data.update(); Vs = np.array([v.co[:] for v in sp.data.vertices])
    # the stained-glass window's trefoil is at the top: keep the end with more width variation up (top arch)
    zt, zb_ = Vs[:, 2].max(), Vs[:, 2].min()
    # face normal (native y) -> out to the side, canted toward the front
    out = Vector((-1 if ST["side"] == "Right" else 1, 0, 0)); cant = math.radians(ST["cant_deg"])
    n = (out * math.cos(cant) + FWD * math.sin(cant)).normalized()
    Rm = Matrix((n.cross(up).normalized(), n, up)).transposed()     # native x -> width (n x up), y -> n, z -> up: right-handed
    sp.data.transform(Rm.to_4x4()); sp.data.update(); Vs = np.array([v.co[:] for v in sp.data.vertices])
    # position: inner face GAP outside the forearm / fist skin near the wrist; bottom at bottom_z; centred on the fist
    side = ST["side"]; wr = wpos(f"mixamorig:{side}Hand"); el = wpos(f"mixamorig:{side}ForeArm")
    Pw = np.array([(mw @ v.co)[:] for v in body.data.vertices])
    near = np.linalg.norm(Pw - np.array(wr[:]), axis=1) < 0.25 / s_seg
    skin_out = float((Pw[near] @ np.array(n[:])).max())
    face_in = float((Vs @ np.array(n[:])).min())
    shift_n = skin_out + ST["gap"] / s_seg - face_in
    cen = Vs.mean(axis=0); wdir = np.array(n.cross(up).normalized()[:])
    shift_w = float((np.array(wr[:]) - cen) @ wdir)
    shift_z = ST["bottom_z"] / s_seg - float(Vs[:, 2].min())
    T = np.array(n[:]) * shift_n + wdir * shift_w + np.array([0, 0, shift_z])
    sp.data.transform(Matrix.Translation(Vector(T))); sp.data.update()
    REP["strap"] = {"side": side, "height_m": ST["height"], "width_m": round(float(np.ptp(Vs @ wdir)) * s_seg, 3),
                    "cant_deg": ST["cant_deg"], "gap_m": ST["gap"], "surface": surface(sp.data)}
    finish_prop(sp, ST["mat"], f"mixamorig:{side}ForeArm")
    props.append(sp)
    # BACK ASSEMBLY (2026-12-17, owner: from behind you see the back of a shield, as in LoL, so the back must read as a real
    # shield, not a flat dark bar): a wooden backboard, two leather arm straps with steel rivets, and a steel rim whose edge
    # band runs the full thickness (the edge-on view keeps a light edge). Own flat-colour materials prop_pavise_* (no
    # texture: a few hundred bytes), every name starting "prop_pavise" so the shield masks (v3_weapons, fit tool) include it.
    if ST.get("back", True):
        Vf = np.array([v.co[:] for v in sp.data.vertices]); nn = np.array(n[:]); uu = np.array([0.0, 0.0, 1.0]); ww = wdir
        A_, B_, C_ = Vf @ ww, Vf @ uu, Vf @ nn
        a0, a1, b0, b1 = np.percentile(A_, 0.5), np.percentile(A_, 99.5), B_.min(), B_.max()
        c0, c1 = np.percentile(C_, 1.0), C_.max()            # inner (arm side) face, outer (front) face
        M = 1.0 / s_seg
        bm = bmesh.new()
        def box(alo, ahi, blo, bhi, clo, chi, mi):
            vs = [bm.verts.new(Vector(ww * a + uu * b + nn * c)) for a in (alo, ahi) for b in (blo, bhi) for c in (clo, chi)]
            for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
                bm.faces.new([vs[i] for i in f]).material_index = mi
        WOOD, LEATHER, STEEL = 0, 1, 2
        # the back parts stand off the inner face by up to 2.1 cm, so near the BOTTOM edge they start 2.5 cm up: tilted
        # inner-face-down (dash, death) they never reach below the prop's own bottom edge (a flush bottom lip did, and the
        # dash floor guard then swung the shield arm 94 deg into the thigh). The edge band protrudes 3 mm on the sides
        # and top only, and sits flush on the bottom.
        rim, lip, inset, bot = 0.003 * M, 0.024 * M, 0.018 * M, 0.025 * M
        # every part that stands off the inner face keeps >= 2.5 cm from the TOP and BOTTOM edges (dash turns the shield
        # over, death lays it down): tilted inner-face-down it never reaches past the prop's own end edges. A first
        # version with a flush lip and a strap at the fist made the dash floor guard swing the arm 94 deg into the thigh.
        bl_, bh_ = b0 + bot, b1 - bot
        box(a0 + inset, a1 - inset, bl_, bh_, c0 - 0.010 * M, c0 + 0.002 * M, WOOD)                               # backboard
        for k in (1, 2, 3):                                                                                       # plank seams
            ak = a0 + inset + (a1 - a0 - 2 * inset) * k / 4
            box(ak - 0.004 * M, ak + 0.004 * M, bl_, bh_, c0 - 0.0115 * M, c0 - 0.009 * M, LEATHER)
        for (alo, ahi, blo, bhi) in ((a0, a0 + lip, bl_, bh_), (a1 - lip, a1, bl_, bh_),
                                     (a0, a1, bl_, bl_ + lip), (a0, a1, bh_ - lip, bh_)):
            box(alo, ahi, blo, bhi, c0 - 0.016 * M, c0 - 0.002 * M, STEEL)                                       # back lip
        for (alo, ahi, blo, bhi) in ((a0 - rim, a0 + 0.006 * M, b0, b1), (a1 - 0.006 * M, a1 + rim, b0, b1),
                                     (a0, a1, b0, b0 + 0.008 * M), (a0, a1, b1 - 0.008 * M, b1)):
            box(alo, ahi, blo, bhi, c0, c1 + 0.002 * M, STEEL)                                                   # edge band
        # two leather arm straps across the board (upper third, where the forearm rides in play), steel rivet at each end
        straps = []
        for bs in (bh_ - lip - 0.08 * M, bh_ - lip - 0.30 * M):
            box(a0 + lip, a1 - lip, bs - 0.026 * M, bs + 0.026 * M, c0 - 0.016 * M, c0 - 0.010 * M, LEATHER)
            for ar in (a0 + lip + 0.02 * M, a1 - lip - 0.02 * M):
                box(ar - 0.012 * M, ar + 0.012 * M, bs - 0.012 * M, bs + 0.012 * M, c0 - 0.019 * M, c0 - 0.016 * M, STEEL)
            straps.append(round(float((a1 - a0 - 2 * lip) * s_seg), 3))
        bk = bpy.data.objects.new("pavise_back", bpy.data.meshes.new("pavise_back")); bpy.context.scene.collection.objects.link(bk)
        bm.to_mesh(bk.data); bm.free(); bk.data.update()
        def flat(name, srgb, rough):
            m = bpy.data.materials.new(name); m.use_nodes = True
            bsdf = next(nd for nd in m.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
            lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
            bsdf.inputs["Base Color"].default_value = (*lin, 1.0); bsdf.inputs["Roughness"].default_value = rough
            bsdf.inputs["Metallic"].default_value = 0.0
            return m
        for m in (flat("prop_pavise_wood", (0.45, 0.33, 0.22), 0.85), flat("prop_pavise_strap", (0.27, 0.18, 0.12), 0.75),
                  flat("prop_pavise_steel", (0.60, 0.64, 0.68), 0.40)):
            bk.data.materials.append(m)
        vg = bk.vertex_groups.new(name=f"mixamorig:{side}ForeArm"); vg.add(list(range(len(bk.data.vertices))), 1.0, "REPLACE")
        REP["strap"]["back"] = {"board_m": [round((a1 - a0 - 2 * inset) * s_seg, 3), round((b1 - b0 - 2 * inset) * s_seg, 3)],
                                "prop_thickness_m": round((c1 - c0) * s_seg, 3), "strap_lengths_m": straps,
                                "tris": len(bk.data.polygons) * 2}
        props.append(bk)

# rest-pose clearance: body (hands excluded) to each prop
dg = bpy.context.evaluated_depsgraph_get()
excl = set()
for s_ in ("Right", "Left"):
    excl |= {b.name for b in bn[f"mixamorig:{s_}Hand"].children_recursive} | {f"mixamorig:{s_}Hand"}
eidx = {g.index for g in body.vertex_groups if g.name in excl}
for p in props:
    pv = BVHTree.FromObject(p, dg); mind = 9.0; n1 = 0
    for v in body.data.vertices:
        if any(g.group in eidx and g.weight >= 0.3 for g in v.groups): continue
        loc, _, _, d = pv.find_nearest(mw @ v.co)
        if loc is None: continue
        mind = min(mind, d); n1 += d < 0.01 / s_seg
    REP.setdefault("rest_clearance", {})[p.data.materials[0].name] = {"min_m": round(mind * s_seg, 4), "verts_within_1cm": int(n1)}

bpy.ops.object.select_all(action="DESELECT")
for p in props: p.select_set(True)
body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.join(); body = bpy.context.view_layer.objects.active
REP["joined_verts"] = len(body.data.vertices); REP["materials"] = [m.name for m in body.data.materials]
if tgt.animation_data: tgt.animation_data.action = None
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
bpy.ops.object.select_all(action="SELECT")
out = os.path.join(OUTD, "rigged.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=False, export_skins=True,
                          export_yup=True, export_apply=False, export_image_format="AUTO", export_materials="EXPORT")
REP["out"] = out; REP["out_bytes"] = os.path.getsize(out)
json.dump(REP, open(os.path.join(OUTD, "prop_attach_report.json"), "w"), indent=1)
sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.color_type = "TEXTURE"
sc.render.resolution_x = sc.render.resolution_y = 640
ctr = Vector((0, 0, 1.0 / s_seg))
for i, (d, foc, dist) in enumerate(((Vector((0, -1, 0.15)), c, 0.45), (Vector((sg_side, 0, 0.1)), c, 0.45),
                                    (Vector((0.3, -1, 0.35)), ctr, 4.2), (Vector((-1, -0.6, 0.3)), ctr, 4.2))):
    cam = bpy.data.objects.new("c%d" % i, bpy.data.cameras.new("c%d" % i)); sc.collection.objects.link(cam)
    d = d.normalized(); cam.location = foc + d * (dist / s_seg)
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 50
    sc.camera = cam; sc.render.filepath = os.path.join(PILOT, "shots", "_v5_%s_grip_%d.png" % (FID, i))
    bpy.ops.render.render(write_still=True)
log(json.dumps(REP))
