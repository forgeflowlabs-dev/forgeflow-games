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
OUTD = os.path.join(MESHY, FID + "_v5a"); os.makedirs(OUTD, exist_ok=True)
GAP = 0.002
WRIST_DEV = float(os.environ.get("WRIST_DEV", "32"))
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
    # fighters_C (2026-12-17). "head": which end of the prop goes UP ("wide" = the end with the wider cross-section,
    # "narrow" = the other); "turn": None = the prop's width axis forward (edge-on to the front camera), "flat_front" =
    # its flat face toward the front (the concept's front view shows the glaive flat-on, lens facing the camera);
    # "turn_flip": half a turn about the long axis (picked from the rest renders shots/_v5_<fid>_grip_*.png).
    # Kemdo: v3x scales the head bone to 1.756 m (old head height); glaive 2.15 m, butt 0.12 m off the floor at rest
    "kemdo": {"scale": ("head", 1.756),
              "grip": {"side": "Right", "prop": "kemdo_glaive", "mat": "prop_glaive", "len": 2.15, "grip_frac": float(os.environ.get("GFRAC", "0.40")),
                       "r": 0.013, "slim": (0.04, 0.66), "turn": "flat_front", "head": "wide",
                       "turn_flip": os.environ.get("TURN_FLIP", "0") == "1"}},
    # Nurrow: snuffer-blade in a REVERSE grip (bell pommel up, blade down past the fist); head 1.511 m (1.399 x 1.08)
    "nurrow": {"scale": ("head", 1.511),
               "grip": {"side": "Right", "prop": "nurrow_blade", "mat": "prop_blade", "len": float(os.environ.get("PLEN", "0.62")),
                        "grip_frac": float(os.environ.get("GFRAC", "0.72")), "r": 0.014, "slim": (0.60, 0.86),
                        "turn": "flat_front", "head": os.environ.get("HEAD", "wide"),
                        "turn_flip": os.environ.get("TURN_FLIP", "0") == "1"}},
    # Odrum: sling-ladle, brass cup up at about head height; head 1.613 m (1.487 x 1.085)
    "odrum": {"scale": ("head", 1.613),
              "grip": {"side": "Right", "prop": "odrum_ladle", "mat": "prop_ladle", "len": float(os.environ.get("PLEN", "1.75")),
                       "grip_frac": float(os.environ.get("GFRAC", "0.45")), "r": 0.016, "slim": (0.04, 0.80),
                       "turn": None, "head": os.environ.get("HEAD", "wide"),
                       "turn_flip": os.environ.get("TURN_FLIP", "0") == "1"}},
    # Ulkro: spear-thrower with the dart loaded, dart point up (vertical carry); head 1.561 m
    "ulkro": {"scale": ("head", 1.561),
              "grip": {"side": "Right", "prop": "ulkro_thrower", "mat": "prop_thrower", "len": float(os.environ.get("PLEN", "1.95")),
                       "grip_frac": float(os.environ.get("GFRAC", "0.33")), "r": 0.014, "slim": (0.26, 0.40),
                       "turn": "flat_front", "head": os.environ.get("HEAD", "narrow"),
                       "turn_flip": os.environ.get("TURN_FLIP", "0") == "1"}},
}[FID]
REP = {"fighter": FID}


def log(*a):
    print("[propv5]", *a, flush=True)


def load(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.context.scene.objects if o not in before]


bpy.ops.wm.read_factory_settings(use_empty=True)
na = load(os.path.join(MESHY, "v4", FID, "rigged.glb"))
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
    # fighters_C 2026-12-18: Nurrow's Meshy rig is a MITTEN (only Thumb + Middle chains; the glove's four fingers are all
    # weighted to Middle): fingers without a chain are left out, and the knuckle row then comes from the mesh (krow)
    ch = {f: [f"mixamorig:{S}Hand{f}{i}" for i in (1, 2, 3, 4) if f"mixamorig:{S}Hand{f}{i}" in bn] for f in FING + ("Thumb",)}
    return {f: c for f, c in ch.items() if len(c) >= 3}


def turn_about(pb, axis_w, ang, pivot_w):
    R = Matrix.Rotation(ang, 4, (wm.to_3x3().inverted() @ axis_w).normalized())
    pv = wm.inverted() @ pivot_w
    pb.matrix = Matrix.Translation(pv) @ R @ Matrix.Translation(-pv) @ pb.matrix
    bpy.context.view_layer.update()


def import_prop(name):
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    objs = load(os.path.join(MESHY, "v4", name, "prop.glb"))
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
if os.environ.get("ORPHAN") == "1" and "Middle" in chains:
    # fighters_C 2026-12-18 (Ulkro): her Meshy rig has NO index chain (Thumb / Middle / Ring / Pinky only); the index
    # finger's vertices are skinned to the hand bone, so it stayed straight and poked out of the grip. Vertices beyond
    # the knuckle row that are skinned to the hand are given to the MIDDLE chain (by distance along the finger), so the
    # orphan finger closes with its neighbour (rest pose, before any posing).
    bpy.context.view_layer.update()
    _hb = f"mixamorig:{S}Hand"; _fd = (wpos(_hb, tail=True) - wpos(_hb)).normalized()
    _roots = [f for f in FING if f in chains]
    _k = sum((wpos(chains[f][0]) for f in _roots), Vector()) / len(_roots)
    _gi = {g.name: g for g in body.vertex_groups}
    _mc = chains["Middle"]; _L = [bn[b].length * wm.to_scale()[0] for b in _mc]
    _hg = _gi[_hb].index; _n = 0
    for v in body.data.vertices:
        if not v.groups or max(v.groups, key=lambda g: g.weight).group != _hg:
            continue
        t_ = (mw @ v.co - _k).dot(_fd)
        if t_ <= 0.008:
            continue
        j_ = 0 if t_ < _L[0] else (1 if t_ < _L[0] + _L[1] else 2)
        for g in list(v.groups):
            body.vertex_groups[g.group].remove([v.index])
        _gi[_mc[j_]].add([v.index], 1.0, "REPLACE"); _n += 1
    log("orphan finger verts given to the middle chain:", _n)
fpb = tgt.pose.bones[f"mixamorig:{S}ForeArm"]; hpb = tgt.pose.bones[f"mixamorig:{S}Hand"]


_KN = None


def krow():
    """knuckle-row axis, pointing from the little-finger side to the index side"""
    global _KN
    bpy.context.view_layer.update()
    if "Index" in chains and "Pinky" in chains:
        return (wpos(chains["Index"][0]) - wpos(chains["Pinky"][0])).normalized()
    # mitten: the spread of the knuckle-zone vertices (dominant on <S>HandMiddle1) across the finger direction, signed
    # toward the thumb root (the index side)
    m1 = chains["Middle"][0]
    if _KN is None:
        gi = body.vertex_groups[m1].index
        _KN = [v.index for v in body.data.vertices if v.groups and max(v.groups, key=lambda g: g.weight).group == gi]
    dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); me_ = ev.to_mesh()
    Q = np.array([(mw @ me_.vertices[i].co)[:] for i in _KN]); ev.to_mesh_clear()
    fd = (wpos(m1, tail=True) - wpos(m1)).normalized(); fdn = np.array(fd[:])
    Q = Q - Q.mean(axis=0); Q = Q - np.outer(Q @ fdn, fdn)
    w_, E_ = np.linalg.eigh(Q.T @ Q); ax = Vector(E_[:, -1][:])
    if (wpos(chains["Thumb"][0]) - wpos(m1)).dot(ax) < 0:
        ax = -ax
    return ax.normalized()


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
FINGS = [f for f in FING if f in chains]
k = sum((wpos(chains[f][0]) for f in FINGS), Vector()) / len(FINGS)
tips = [wpos(chains[f][-1], tail=True) for f in FINGS]
pn = axis.cross(fdir).normalized()
_tipcurl = sum((t_ - k).dot(pn) for t_ in tips) / len(tips)
# fighters_C 2026-12-18: the palm side from the curl of the finger tips only works on a curled rest hand. Nurrow's
# mitten is modelled straight (mean tip offset ~0): the sign was a coin toss and put the handle on the BACK of the hand.
# Then use anatomy: for a right hand the palm normal is (little -> index) x (finger direction); for a left hand, minus.
_anat = (krow().cross(fdir)).normalized() * (1 if S == "Right" else -1)
if abs(_tipcurl) < 0.01 / s_seg:
    pn = pn if pn.dot(_anat) > 0 else -pn
elif _tipcurl < 0:
    pn = -pn
log("palm side: tip curl %.4f m, anatomical agree %s" % (_tipcurl * s_seg, pn.dot(_anat) > 0))

# prop: scale, slim the grip section
prop, V = import_prop(G["prop"])
z0, z1 = V[:, 2].min(), V[:, 2].max()
# orientation of the native z: spear -> head (widest top section) up; bow: symmetric
if G["prop"].endswith("spear") or G.get("head"):
    def width(sel): return float(np.ptp(V[sel][:, 0])) if sel.sum() > 3 else 0
    top = width(V[:, 2] > z1 - 0.15 * (z1 - z0)); bot = width(V[:, 2] < z0 + 0.15 * (z1 - z0))
    REP["prop_end_widths_top_bottom"] = [round(top, 4), round(bot, 4)]
    if (bot > top) if G.get("head", "wide") == "wide" else (top > bot):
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
prox = sum(bn[ch[0]].length * wm.to_scale()[0] for f, ch in chains.items() if f != "Thumb") / len(FINGS)
GRIP_BACK = float(os.environ.get("GRIP_BACK", "0.3333"))   # fighters_C 2026-12-18: 1.0 closes the Meshy mitten fingers round the shaft (0.333 left them straight, hooked on the fingertips)   # shaft depth behind the knuckle row, x the proximal phalanx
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


_pv = list(dom.get(hb, []))
if os.environ.get("CURL") == "coupled":
    # fighters_C 2026-12-18 (Ulkro): the root-phalanx verts lie in the palm on a Meshy hand (her "pinky" root verts sat
    # 6-13 mm inside the handle and no finger turn could clear them): they count as palm when placing the handle
    _pv += [i for f_, ch_ in chains.items() if f_ != "Thumb" for i in dom.get(ch_[0], [])]
pg = gaps(_pv)
if pg and min(pg) < GAP:
    c = c + pn * (GAP - min(pg))
digits = {}
for f, (fn, sg) in curls.items():
    ch = chains[f]; lim = (25, 35, 25) if f == "Thumb" else (95, 95, 55)   # tip joint <= 55: fused Meshy glove tips spike past it (Ardit run 1)
    angs = [0, 0, 0]; info = []
    # fighters_C 2026-12-18 CURL=coupled: curl all three joints together first (1 : 1 : 0.6, as a real fist closes),
    # backing off one step at first contact, then let each joint close on its own. The joint-by-joint order alone
    # swings a straight mitten finger shut at the knuckle until its TIP touches the shaft (a hook, not a wrap).
    if os.environ.get("CURL") == "coupled" and f != "Thumb":
        allv = [i for b in ch for i in dom.get(b, [])]; last = (0, 0, 0)
        g_ = gaps(allv)
        if g_ and min(g_) < 0:
            # fighters_C 2026-12-18 (Ulkro): a finger already INSIDE the handle at rest (Meshy rig with no index chain;
            # its "pinky" sat 6-13 mm inside) is first turned at its root, the smallest way either side, until clear
            for a in [x * sgn_ for x in range(2, 62, 2) for sgn_ in (-1, 1)]:
                fn((a, 0, 0), sg); bpy.context.view_layer.update(); g_ = gaps(allv)
                if not g_ or min(g_) >= GAP:
                    last = (a, 0, 0); break
            fn(last, sg); bpy.context.view_layer.update()
        a0_ = last[0]
        for a in range(0, 96, 2):
            t_ = (min(a0_ + a, lim[0]), min(a, lim[1]), min(int(a * 0.6), lim[2]))
            fn(t_, sg); bpy.context.view_layer.update()
            g_ = gaps(allv)
            if g_ and min(g_) < GAP: break
            last = t_
        angs = list(last); fn(tuple(angs), sg); bpy.context.view_layer.update()
    if os.environ.get("CURL") == "coupled" and f == "Thumb":
        # a thumb that already sits INSIDE the shaft at rest is opened (extended) at its root until it clears
        allv = [i for b in ch for i in dom.get(b, [])]
        g_ = gaps(allv)
        if g_ and min(g_) < 0:
            for a in [x * sgn_ for x in range(2, 62, 2) for sgn_ in (-1, 1)]:   # smallest turn either way that clears
                fn((a, 0, 0), sg); bpy.context.view_layer.update(); g_ = gaps(allv)
                if not g_ or min(g_) >= 0.002 / s_seg:
                    angs = [a, 0, 0]; break
            fn(tuple(angs), sg); bpy.context.view_layer.update()
    for j in range(3):
        own = [i for b in ch[j:j + 1] + (ch[3:] if j == 2 else []) for i in dom.get(b, [])]
        dist = [i for b in ch[j:] for i in dom.get(b, [])]
        a_ok = angs[j]; g_ok = None
        for a in range((angs[j] if angs[j] > 0 else -10), lim[j] + 1, 2):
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
elif G.get("turn") == "flat_front":
    ang_b = math.pi / 2          # native thin axis (the flat face's normal) -> forward, width -> sideways
else:
    ang_b = 0.0
if G.get("turn_flip"):
    ang_b += math.pi
q_ax = Vector((0, 0, 1)).rotation_difference(axis)
fw_p = (FWD - axis * FWD.dot(axis)).normalized()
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
REP["grip"]["prop_lowest_rest_m"] = round(min((v.co.z for v in me.vertices)) * s_seg, 3)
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
