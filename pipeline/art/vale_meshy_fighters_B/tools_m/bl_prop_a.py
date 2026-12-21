"""VALE Meshy pilot, route A (2026-12-17): the v4 multi-image body (empty hands) + the SEPARATE Meshy lamp-staff prop
(single-image smart topology, meshy/v4/dunsom_prop/prop.glb) -> meshy/dunsom_v4a/rigged.glb, which bl_build.py then
builds with the same v3x weapon method as route B (carry pose, authored strikes, upright / floor / body guards, checks).

usage: blender -b -P bl_prop_a.py

1. right hand turned to the orientation Meshy itself gave the staff hand on the B model (knuckle row ~vertical)
2. fingers + thumb curled into a power grip around the shaft (tightest preset that still encloses the shaft, then
   one coupled curl per digit to a 2 mm skin gap), baked into the rest pose
3. the prop: scaled to the v3 shipped staff length, hook + lantern turned OUTWARD (-X), shaft through the fist tunnel,
   butt 12 cm off the floor; skinned 100 % to the hand bone (rigid = attached to the bone), joined as its own
   material "lampstaff" so bl_build / v3x find it by material, not by guessing geometry
4. report: tunnel room, shaft radius, per-digit gaps, prop open edges, body vertices inside the prop
"""
import json, math, os
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

PILOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MESHY = os.path.join(PILOT, "meshy")
OUTD = os.path.join(MESHY, "dunsom_v4a"); os.makedirs(OUTD, exist_ok=True)
HEAD_Z = 1.68            # v3x CFG dunsom_v3 head_z: segment() scales the body so the head bone sits here
STAFF_LEN = 2.20         # v3 shipped staff length (v3x staff_len)
BUTT_Z = float(os.environ.get("BUTT_Z", "0.12"))   # v3x min_z for the crook (A2: 0.22, grip lower on the staff)
GAP = 0.002
REP = {}


def log(*a):
    print("[propA]", *a, flush=True)


def load(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.context.scene.objects if o not in before]


bpy.ops.wm.read_factory_settings(use_empty=True)
# B's staff hand orientation (Meshy modelled that fist around a vertical staff)
nb = load(os.path.join(MESHY, "dunsom_v4b", "rigged.glb"))
ab = next(o for o in nb if o.type == "ARMATURE")
RB = (ab.matrix_world @ ab.data.bones["mixamorig:RightHand"].matrix_local).to_3x3().normalized()
for o in nb:
    bpy.data.objects.remove(o, do_unlink=True)

na = load(os.path.join(MESHY, "dunsom_v4", "rigged.glb"))
tgt = next(o for o in na if o.type == "ARMATURE"); body = next(o for o in na if o.type == "MESH")
wm = tgt.matrix_world; bn = tgt.data.bones
s_seg = HEAD_Z / (wm @ bn["mixamorig:Head"].head_local).z
log("v4 body verts", len(body.data.vertices), "segment scale will be %.4f" % s_seg)

bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE")
for pb in tgt.pose.bones:
    pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0)
bpy.context.view_layer.update()
def wpos(name, tail=False):
    pb = tgt.pose.bones[name]
    return wm @ (pb.tail if tail else pb.head)


S = "Right"
FING = ("Index", "Middle", "Ring", "Pinky")
chains = {f: [f"mixamorig:{S}Hand{f}{i}" for i in (1, 2, 3, 4) if f"mixamorig:{S}Hand{f}{i}" in bn] for f in FING + ("Thumb",)}
up = Vector((0, 0, 1))


def krow():
    bpy.context.view_layer.update()
    a = (wpos(chains["Index"][0]) - wpos(chains["Pinky"][0])).normalized()
    return a


# (first run, 2026-12-17: copying B's hand matrix left the knuckle row 59 deg off vertical - the two Meshy rigs do not
# share bone rolls.) Anatomical turn instead: the forearm twists (pronation / supination, split 50/50 forearm / hand so
# the wrist skin does not candy-wrap) until the knuckle row points as close to UP as a fist square to the forearm can,
# then the wrist deviates up to 20 deg (the natural grip diagonal) toward vertical.
fpb = tgt.pose.bones["mixamorig:RightForeArm"]; hpb = tgt.pose.bones["mixamorig:RightHand"]
fdir0 = (wpos("mixamorig:RightForeArm", tail=True) - wpos("mixamorig:RightForeArm")).normalized()
k0 = krow()
if k0.dot(up) < 0:
    k0 = -k0; SIGNROW = -1
else:
    SIGNROW = 1
tgt_dir = (up - fdir0 * up.dot(fdir0)).normalized()
kp = (k0 - fdir0 * k0.dot(fdir0)).normalized()
tw = math.atan2(fdir0.dot(kp.cross(tgt_dir)), kp.dot(tgt_dir))


def turn_about(pb, axis_w, ang, pivot_w):
    awi = wm.inverted(); R = Matrix.Rotation(ang, 4, (wm.to_3x3().inverted() @ axis_w).normalized())
    pv = awi @ pivot_w
    pb.matrix = Matrix.Translation(pv) @ R @ Matrix.Translation(-pv) @ pb.matrix
    bpy.context.view_layer.update()


hm = hpb.matrix.copy()
turn_about(fpb, fdir0, tw * 0.5, wpos("mixamorig:RightForeArm"))
hpb.matrix = hm; bpy.context.view_layer.update()
turn_about(hpb, fdir0, tw, wpos("mixamorig:RightHand"))
k1 = krow() * SIGNROW
dev_ax = k1.cross(up)
dev = min(math.radians(float(os.environ.get("WRIST_DEV", "20"))), k1.angle(up))   # A2: 32 (ulnar deviation range ~30-40 deg)
if dev_ax.length > 1e-6:
    turn_about(hpb, dev_ax.normalized(), dev, wpos("mixamorig:RightHand"))
axis = krow() * SIGNROW
REP["forearm_hand_twist_deg"] = round(math.degrees(tw), 1)
REP["wrist_deviation_deg"] = round(math.degrees(dev), 1)
REP["staff_axis_vs_vertical_deg"] = round(math.degrees(axis.angle(up)), 1)
fdir = (wpos("mixamorig:RightHand", tail=True) - wpos("mixamorig:RightHand")).normalized()
knuck = [wpos(chains[f][0]) for f in FING]
k = sum(knuck, Vector()) / len(knuck)
tips = [wpos(chains[f][-1], tail=True) for f in FING]
pn = axis.cross(fdir).normalized()
if sum(((t_ - k).dot(pn) for t_ in tips)) < 0:
    pn = -pn

# ---------------------------------------------------------------- prop: measure its shaft first (radius at the grip)
npz = load(os.path.join(MESHY, "v4", "dunsom_prop", "prop.glb"))
prop = next(o for o in npz if o.type == "MESH")
prop.data.transform(prop.matrix_world); prop.matrix_world = Matrix.Identity(4)
prop.parent = None
for o in npz:
    if o is not prop:
        bpy.data.objects.remove(o, do_unlink=True)
V = np.array([v.co[:] for v in prop.data.vertices])
z0, z1 = V[:, 2].min(), V[:, 2].max()
kscale = (STAFF_LEN / s_seg) / (z1 - z0)        # pre-segment units
shaft = V[(V[:, 2] > z0 + 0.05 * (z1 - z0)) & (V[:, 2] < z0 + 0.55 * (z1 - z0))]
sc_xy = shaft[:, :2].mean(axis=0)
topv = V[V[:, 2] > z0 + 0.75 * (z1 - z0)]
hook = topv[:, :2].mean(axis=0) - sc_xy
# grip height on the staff: the fist centre must sit at the butt + this length (computed after the tunnel)
r_list = []
for zz in np.linspace(z0 + 0.3 * (z1 - z0), z0 + 0.6 * (z1 - z0), 7):
    sl = V[np.abs(V[:, 2] - zz) < 0.01]
    if len(sl) > 6:
        r_list.append(np.median(np.linalg.norm(sl[:, :2] - sc_xy, axis=1)))
r_shaft0 = float(np.median(r_list)) * kscale
# first run: at 2.20 m the Meshy shaft is 2.3 cm in radius (4.6 cm thick) and no curl of this hand encloses it
# (best tunnel 1.5 cm). The SHAFT only (below the hook, blended out before it) is slimmed to R_SHAFT; the hook and
# the lantern keep their shape and size.
R_SHAFT = float(os.environ.get("R_SHAFT", "0.011"))   # run 3: 0.017 still left the fingers open; 0.011 = A1 (shipped candidate)
kr = min(1.0, R_SHAFT / r_shaft0)
L_ = z1 - z0
fr = (V[:, 2] - z0) / L_
blend = np.clip((0.68 - fr) / 0.08, 0, 1)            # 1 below 60 % of the length, 0 above 68 %
ks = 1 - (1 - kr) * blend
V2 = V.copy(); V2[:, :2] = sc_xy + (V[:, :2] - sc_xy) * ks[:, None]
prop.data.vertices.foreach_set("co", V2.astype(np.float32).ravel()); prop.data.update()
r_shaft = r_shaft0 * kr
REP["prop_native_len_m"] = round(float(z1 - z0), 3); REP["prop_scale"] = round(kscale, 3)
REP["shaft_radius_meshy_m"] = round(r_shaft0, 4); REP["shaft_radius_at_grip_m"] = round(r_shaft, 4)
log("prop: native length %.3f, scale %.3f, shaft radius %.4f m, hook offset %s" % (z1 - z0, kscale, r_shaft, hook.round(3)))

# ---------------------------------------------------------------- finger curl (close_fingers method, compact)
bwi = body.matrix_world.inverted(); bw3 = body.matrix_world.to_3x3(); bl3 = bwi.to_3x3()
curls = {}
for f, ch in chains.items():
    pbs = [tgt.pose.bones[b] for b in ch]
    base = [pb.matrix_basis.copy() for pb in pbs[:3]]
    def set_angles(angs, sg, pbs=pbs, base=base):
        for j in range(3):
            pbs[j].matrix_basis = base[j] @ Matrix.Rotation(math.radians(angs[j]) * sg, 4, "X")
    def tip(pbs=pbs):
        bpy.context.view_layer.update()
        return wm @ (pbs[3].head if len(pbs) > 3 else pbs[2].tail)
    set_angles((0, 0, 0), 1); t0 = tip(); set_angles((20, 20, 20), 1); t1 = tip(); set_angles((0, 0, 0), 1)
    curls[f] = (set_angles, 1 if (t1 - t0).dot(pn) > 0 else -1)


def apply_curl(fing, thumb):
    for f, (fn, sg) in curls.items():
        fn(thumb if f == "Thumb" else fing, sg)
    bpy.context.view_layer.update()


u_ = axis.orthogonal().normalized(); w_ = axis.cross(u_).normalized()
dirs = [(u_ * math.cos(2 * math.pi * j / 8) + w_ * math.sin(2 * math.pi * j / 8)) for j in range(8)]


def tunnel():
    dg = bpy.context.evaluated_depsgraph_get()
    bv = BVHTree.FromObject(body, dg)
    def inside(q):
        ql = bwi @ q; n_odd = 0
        for d in ((0.31, 0.27, 0.91), (-0.83, 0.41, -0.38), (0.22, -0.95, 0.19)):
            d = Vector(d).normalized(); o = ql.copy(); n = 0
            for _ in range(64):
                h = bv.ray_cast(o, d)
                if h[0] is None:
                    break
                n += 1; o = h[0] + d * 1e-5
            n_odd += n % 2
        return n_odd >= 2
    def encl(q):
        ql = bwi @ q; mind = 9.0
        for d in dirs:
            h = bv.ray_cast(ql, (bl3 @ d).normalized(), 0.08)
            if h[0] is None:
                return 0.0
            mind = min(mind, (bw3 @ (h[0] - ql)).length)
        return mind
    P = [wm @ tgt.pose.bones[b].head for ch in chains.values() for b in ch] + [k]
    lo = Vector((min(p.x for p in P), min(p.y for p in P), min(p.z for p in P))) - Vector((0.02, 0.02, 0.02))
    hi = Vector((max(p.x for p in P), max(p.y for p in P), max(p.z for p in P))) + Vector((0.02, 0.02, 0.02))
    st = 0.004; best = (0.0, None)
    n = [int((hi[i] - lo[i]) / st) + 1 for i in range(3)]
    for ix in range(n[0]):
        for iy in range(n[1]):
            for iz in range(n[2]):
                q = lo + Vector((ix, iy, iz)) * st
                e = encl(q)
                if e > best[0] and not inside(q):
                    best = (e, q.copy())
    return best


# (run 2: the tunnel search never found room for the shaft in a pre-curled hand and fell back to the loosest curl -
# fingers barely closed, shots/_propA_grip_*.png.) Handle placed where a power grip holds it instead (close_fingers'
# own starting point): in front of the palm at the knuckle row, set back a third of a proximal phalanx toward the
# wrist, off the palm skin by radius + gap; then every digit curls onto it (below).
apply_curl((0, 0, 0), (0, 0, 0))
dg = bpy.context.evaluated_depsgraph_get(); bv0 = BVHTree.FromObject(body, dg)
o_ = bwi @ (k - pn * 0.003)
hit = bv0.ray_cast(o_, (bl3 @ pn).normalized(), 0.2)
palm_skin = (bw3 @ (hit[0] - o_)).length - 0.003 if hit[0] is not None else 0.02
prox = sum(bn[ch[0]].length * wm.to_scale()[0] for f, ch in chains.items() if f != "Thumb") / 4
c = k - fdir * (prox / 3) + pn * (palm_skin + r_shaft + GAP)
REP["curl_preset"] = {"method": "power grip: handle at the palm crease, each digit curled onto it",
                      "palm_skin_m": round(palm_skin, 4), "proximal_phalanx_m": round(prox, 4)}
radius = r_shaft
vidx = {}
for f, ch in chains.items():
    gi = {body.vertex_groups[b].index for b in ch if b in body.vertex_groups}
    vidx[f] = [v.index for v in body.data.vertices if any(g.group in gi and g.weight >= 0.5 for g in v.groups)]
hb = "mixamorig:RightHand"
vidx["_palm"] = [v.index for v in body.data.vertices if any(g.group == body.vertex_groups[hb].index and g.weight >= 0.5 for g in v.groups)]
mw = body.matrix_world


def gaps(f):
    dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); evm = ev.to_mesh()
    ds = []
    for i in vidx[f]:
        q_ = mw @ evm.vertices[i].co - c
        along = q_.dot(axis)
        if abs(along) > 0.08:          # only skin around the grip span
            continue
        ds.append((q_ - axis * along).length - radius)
    ev.to_mesh_clear()
    return ds


pg = gaps("_palm")
palm_push = 0.0
if pg and min(pg) < GAP:
    palm_push = GAP - min(pg); c = c + pn * palm_push
REP["palm_push_m"] = round(palm_push, 4)
digits = {}
# 2026-12-17 (owner: "half-open hand is still open"): the coupled curl below stopped each finger at the FIRST contact of
# any of its skin (the proximal segment), so the middle and tip never wrapped. GRIP=seq (default) closes joint by joint
# like a real power grip: joint j bends until ITS OWN segment's skin reaches the shaft (GAP), then the next joint.
GRIP = os.environ.get("GRIP", "seq")
# Meshy's gloved fingers are fused: few skin verts weigh >= 0.5 on ONE finger bone, so each vert goes to its
# dominant group; joint j checks its own segment (stop at GAP) and everything distal (stop on any penetration).
gname = {g.index: g.name for g in body.vertex_groups}
dom = {}
for v in body.data.vertices:
    if v.groups:
        g = max(v.groups, key=lambda g: g.weight); dom.setdefault(gname[g.group], []).append(v.index)
seg_vidx = {}
for f, ch in chains.items():
    for j in range(3):
        own = ch[j:j + 1] + (ch[3:] if j == 2 else [])
        seg_vidx[(f, j)] = [i for b in own for i in dom.get(b, [])]
        seg_vidx[(f, j, "distal")] = [i for b in ch[j:] for i in dom.get(b, [])]


def seg_gap(f, j):
    vidx["_seg"] = seg_vidx[(f, j)]; ds = gaps("_seg")
    vidx["_seg"] = seg_vidx[(f, j, "distal")]; dd = gaps("_seg")
    return (min(ds) if ds else None, sum(1 for x in dd if x < 0))


for f, (fn, sg) in (curls.items() if GRIP == "seq" else []):
    lim = (25, 35, 25) if f == "Thumb" else (95, 105, 85)   # thumb lies along the shaft (cannot reach round it on this glove)
    angs = [0, 0, 0]; info = []
    for j in range(3):
        a_ok = angs[j]; g_ok = None
        for a in range(-10, lim[j] + 1, 2):
            angs[j] = a; fn(tuple(angs), sg); bpy.context.view_layer.update()
            mg, ins = seg_gap(f, j)
            if ins:
                break
            if mg is None:          # no skin of this segment near the grip span: bend with the finger, stop on penetration
                a_ok = a; continue
            if mg < GAP:
                break
            a_ok, g_ok = a, mg
        angs[j] = a_ok; fn(tuple(angs), sg); bpy.context.view_layer.update()
        info.append({"flex_deg": a_ok, "gap_m": None if g_ok is None else round(g_ok, 4)})
    ds = gaps(f)
    digits[f] = {"method": "joint by joint", "joints": info, "flex_deg": list(angs),
                 "closest_gap_m": round(min(ds), 4) if ds else None,
                 "verts_within_5mm": sum(1 for x in ds if 0 <= x < 0.005), "verts_inside_shaft": sum(1 for x in ds if x < 0)}
for f, (fn, sg) in (curls.items() if GRIP != "seq" else []):
    full = (30, 50, 35) if f == "Thumb" else (80, 90, 60)
    best = None
    for ti in range(-4, 27):
        t = ti / 20.0
        angs = tuple(round(x * t) for x in full)
        fn(angs, sg); bpy.context.view_layer.update()
        ds = gaps(f)
        if not ds:
            continue
        mg = min(ds)
        cost = 100 * max(0.0, -mg) + abs(mg - GAP)
        if best is None or cost < best[0]:
            best = (cost, angs, mg, sum(1 for x in ds if 0 <= x < 0.005), sum(1 for x in ds if x < 0), t)
    if best is None:
        digits[f] = "no skin near the grip"; continue
    _, angs, mg, near5, ins, t = best
    fn(angs, sg); bpy.context.view_layer.update()
    digits[f] = {"curl": t, "flex_deg": list(angs), "closest_gap_m": round(mg, 4), "verts_within_5mm": near5, "verts_inside_shaft": ins}
REP["digits"] = digits
bpy.ops.object.mode_set(mode="OBJECT")

# bake the grip into the rest pose
mod = next(md for md in body.modifiers if md.type == "ARMATURE")
bpy.context.view_layer.objects.active = body
with bpy.context.temp_override(object=body, active_object=body, selected_objects=[body]):
    bpy.ops.object.modifier_apply(modifier=mod.name)
nm_ = body.modifiers.new("Armature", "ARMATURE"); nm_.object = tgt
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()

# ---------------------------------------------------------------- place the prop
# native: shaft along +Z (butt at z0), hook + lantern offset `hook` in xy. Turn the hook to world -X (outward of the
# right hand), then native Z -> staff axis, scale, butt to BUTT_Z (pre-segment units) on the line through the fist.
me = prop.data
me.transform(Matrix.Translation((-sc_xy[0], -sc_xy[1], -z0)))
h_ang = math.atan2(hook[1], hook[0])
me.transform(Matrix.Rotation(math.pi - h_ang, 4, "Z"))            # hook -> -X
me.transform(Matrix.Scale(kscale, 4))
q_ax = Vector((0, 0, 1)).rotation_difference(axis)
me.transform(q_ax.to_matrix().to_4x4())
zb = BUTT_Z / s_seg
tb = (zb - c.z) / axis.z
butt = c + axis * tb
me.transform(Matrix.Translation(butt))
me.update()
REP["grip_from_butt_m"] = round(-tb * s_seg, 3)
REP["fist_centre_pre_scale"] = [round(x, 4) for x in c]

# prop surface report: open edges (decides the solid test in v3x), tris
bm = bmesh.new(); bm.from_mesh(me)
REP["prop_tris"] = sum(len(f.verts) - 2 for f in bm.faces)
REP["prop_open_edges"] = sum(1 for e in bm.edges if len(e.link_faces) == 1)
REP["prop_nonmanifold_edges"] = sum(1 for e in bm.edges if len(e.link_faces) > 2)
bm.free()

# body vertices inside / close to the prop (hand excluded), rest pose
dg = bpy.context.evaluated_depsgraph_get()
pv = BVHTree.FromObject(prop, dg)
hand_set = {b.name for b in bn["mixamorig:RightHand"].children_recursive} | {"mixamorig:RightHand"}
hidx = {g.index for g in body.vertex_groups if g.name in hand_set}
near_cnt = 0; min_d = 9.0
for v in body.data.vertices:
    if any(g.group in hidx and g.weight >= 0.3 for g in v.groups):
        continue
    p = mw @ v.co
    loc, nor, _, d = pv.find_nearest(p)
    if loc is None:
        continue
    min_d = min(min_d, d)
    if d < 0.01:
        near_cnt += 1
REP["rest_body_to_prop_min_m"] = round(min_d, 4); REP["rest_body_verts_within_1cm_of_prop"] = near_cnt

# rigid: every prop vertex 100 % on the hand bone; material named so v3x finds it
for m in me.materials:
    if m:
        m.name = "lampstaff"
vg = prop.vertex_groups.new(name="mixamorig:RightHand")
vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
bpy.ops.object.select_all(action="DESELECT")
prop.select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
REP["joined_verts"] = len(body.data.vertices); REP["materials"] = [m.name for m in body.data.materials]

if tgt.animation_data:
    tgt.animation_data.action = None
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
bpy.ops.object.select_all(action="SELECT")
out = os.path.join(OUTD, "rigged.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=False, export_skins=True,
                          export_yup=True, export_apply=False, export_image_format="AUTO", export_materials="EXPORT")
REP["out"] = out; REP["out_bytes"] = os.path.getsize(out)
json.dump(REP, open(os.path.join(OUTD, "prop_attach_report.json"), "w"), indent=1)
# rest-pose grip close-ups straight from Blender (no viewer in between)
sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.color_type = "TEXTURE"
sc.render.resolution_x = sc.render.resolution_y = 640
for i, d in enumerate((Vector((0, -1, 0.15)), Vector((-1, 0, 0.1)), Vector((-0.5, 0.8, 0.2)), Vector((-1, -1, 0.9)))):
    cam = bpy.data.objects.new("c%d" % i, bpy.data.cameras.new("c%d" % i)); sc.collection.objects.link(cam)
    d = d.normalized(); cam.location = c + d * (0.42 if i < 3 else 3.2)
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 50
    sc.camera = cam; sc.render.filepath = os.path.join(PILOT, "shots", "_propA_grip_%d.png" % i)
    bpy.ops.render.render(write_still=True)
log(json.dumps(REP))
