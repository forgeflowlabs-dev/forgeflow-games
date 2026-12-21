"""fighters_D 2026-12-18 (Rishal): TWO knives in a REVERSE grip, one per hand, both rigid on their hand bones inside the
GLB (no engine change: the catalog's weapon_r / weapon_l sockets are prop.R / prop.L). Derived from bl_prop_v5.py
(left untouched for Tunlan / Vashil).

usage: blender -b -P bl_prop_dual.py -- rishal

per hand (Right then Left, the SAME Meshy knife, a second copy - not mirrored):
  1. no forearm twist / wrist deviation (the reverse grip lies along the natural knuckle row, so the Mixamo clips keep
     their own hand turns)
  2. the knife's orientation comes from its geometry: the guard = the widest slice in the lower half, the pommel end is
     the end nearer the guard, the tip the far end; the cutting edge = the CONVEX side of the curved blade (the tip
     bends toward the spine)
  3. handle centre (the narrow section between the pommel ring and the guard) at the palm crease; each finger closed
     JOINT BY JOINT onto it (2 mm skin gap; stop on penetration), the thumb over the pommel side; baked into the rest pose
  4. knife: blade out of the LITTLE-FINGER side of the fist (reverse grip), cutting edge facing the knuckles' direction
     (away from the wrist), 100 % on the hand bone, own material prop_knife_r / prop_knife_l, joined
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
CFG = {
    # Rishal: old model's head bone 1.549 m (in game x art.scale 1.12); knife 0.42 m (0.47 m in game, the old knife's
    # tip sat 0.48 m from its grip socket); handle radius 11 mm
    "rishal": {"scale": ("head", 1.549), "prop": "rishal_knife", "len": float(os.environ.get("KNIFE_LEN", "0.42")),
               "r": 0.011, "slim_win": 0.035,
               "grips": [("Right", "prop_knife_r"), ("Left", "prop_knife_l")]},
}[FID]
REP = {"fighter": FID}


def log(*a):
    print("[propdual]", *a, flush=True)


def load(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.context.scene.objects if o not in before]


bpy.ops.wm.read_factory_settings(use_empty=True)
na = load(os.path.join(MESHY, "v4", FID, "rigged.glb"))
tgt = next(o for o in na if o.type == "ARMATURE"); body = next(o for o in na if o.type == "MESH")
wm = tgt.matrix_world; bn = tgt.data.bones; mw = body.matrix_world
Pb = np.array([(mw @ v.co)[:] for v in body.data.vertices])
s_seg = CFG["scale"][1] / (wm @ bn["mixamorig:Head"].head_local).z
REP["segment_scale"] = round(s_seg, 4); REP["body_verts"] = len(Pb)
log("body verts %d, segment scale %.4f" % (len(Pb), s_seg))

bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE")
for pb in tgt.pose.bones:
    pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0)
bpy.context.view_layer.update()
FING = ("Index", "Middle", "Ring", "Pinky")


def wpos(name, tail=False):
    pb = tgt.pose.bones[name]
    return wm @ (pb.tail if tail else pb.head)


def chains_of(S):
    d = {f: [f"mixamorig:{S}Hand{f}{i}" for i in (1, 2, 3, 4) if f"mixamorig:{S}Hand{f}{i}" in bn] for f in FING + ("Thumb",)}
    return {f: c for f, c in d.items() if c}


def surface(me):
    bm = bmesh.new(); bm.from_mesh(me)
    r = {"tris": sum(len(f.verts) - 2 for f in bm.faces), "open_edges": sum(1 for e in bm.edges if len(e.link_faces) == 1),
         "nonmanifold_edges": sum(1 for e in bm.edges if len(e.link_faces) > 2)}
    bm.free(); return r


# ================================================================ the knife, native frame: z pommel -> tip, x edge side
bpy.ops.object.mode_set(mode="OBJECT")
objs = load(os.path.join(MESHY, "v4", CFG["prop"], "prop.glb"))
meshes = [o for o in objs if o.type == "MESH"]
for o in meshes:
    o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4); o.parent = None
if len(meshes) > 1:
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]; bpy.ops.object.join()
knife = bpy.context.view_layer.objects.active if len(meshes) > 1 else meshes[0]
for o in objs:
    if o.name in bpy.data.objects and o is not knife and o.type != "MESH":
        bpy.data.objects.remove(o, do_unlink=True)
# 2026-12-18: the Meshy knife comes at 3154 triangles; two of them on an 8000-triangle body is 14.3k, over the 8-11k
# budget. Collapse each knife to KNIFE_TRIS (default 1300 -> about 10.6k in all) before measuring it, so the handle /
# guard / edge numbers below describe the mesh that ships.
_kt = int(os.environ.get("KNIFE_TRIS", "1300")); _t0 = sum(len(p.vertices) - 2 for p in knife.data.polygons)
if _kt and _t0 > _kt:
    # weld the UV-seam duplicates first (UVs live on the face corners, so they survive): collapsing an unwelded mesh
    # pulled the two sides of every seam apart (v3: 2056 open edges, 18 m of cracks for the outline pass to ink)
    _bm = bmesh.new(); _bm.from_mesh(knife.data)
    bmesh.ops.remove_doubles(_bm, verts=_bm.verts, dist=1e-5); _bm.to_mesh(knife.data); _bm.free(); knife.data.update()
    bpy.context.view_layer.objects.active = knife
    _md = knife.modifiers.new("dec", "DECIMATE"); _md.decimate_type = "COLLAPSE"; _md.ratio = _kt / _t0
    _md.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=_md.name)
    log("knife decimated %d -> %d triangles" % (_t0, sum(len(p.vertices) - 2 for p in knife.data.polygons)), surface(knife.data))
REP["knife_tris_src"] = _t0
V = np.array([v.co[:] for v in knife.data.vertices]); c0 = V.mean(axis=0)
w_, E =np.linalg.eigh(np.cov((V - c0).T)); E = E[:, ::-1]      # columns: long, mid, thin
if np.linalg.det(E) < 0: E[:, 2] *= -1
knife.data.transform(Matrix.Translation((-c0[0], -c0[1], -c0[2])))
R_ = Matrix([list(E[:, 0]), list(E[:, 1]), list(E[:, 2])])
knife.data.transform(Matrix([[R_[1][0], R_[1][1], R_[1][2], 0], [R_[2][0], R_[2][1], R_[2][2], 0], [R_[0][0], R_[0][1], R_[0][2], 0], [0, 0, 0, 1]]))
knife.data.update()


def kv():
    return np.array([v.co[:] for v in knife.data.vertices])


def profile(V, n=60):
    z0, z1 = V[:, 2].min(), V[:, 2].max(); edges = np.linspace(z0, z1, n + 1); out = []
    for a, b in zip(edges[:-1], edges[1:]):
        s = V[(V[:, 2] >= a) & (V[:, 2] < b)]
        out.append((0.5 * (a + b), float(np.ptp(s[:, 0])) if len(s) > 3 else 0.0, float(np.ptp(s[:, 1])) if len(s) > 3 else 0.0,
                    s[:, :2].mean(axis=0) if len(s) > 3 else None))
    return out


V = kv(); pr = profile(V); n = len(pr)
wid = np.array([p[1] for p in pr])
g_lo = int(np.argmax(wid[: n // 2])); g_hi = n // 2 + int(np.argmax(wid[n // 2:]))
# the guard is the widest slice; it sits in the pommel half
if wid[g_hi] > wid[g_lo]:
    knife.data.transform(Matrix.Rotation(math.pi, 4, "X")); knife.data.update(); V = kv(); pr = profile(V); wid = np.array([p[1] for p in pr])
z0 = V[:, 2].min(); knife.data.transform(Matrix.Translation((0, 0, -z0))); knife.data.update(); V = kv()
kscale = (CFG["len"] / s_seg) / float(V[:, 2].max())
knife.data.transform(Matrix.Scale(kscale, 4)); knife.data.update(); V = kv(); L = float(V[:, 2].max())
pr = profile(V); wid = np.array([p[1] for p in pr]); zc = np.array([p[0] for p in pr])
g = int(np.argmax(wid[: n // 2]))
# handle = the narrow run between the pommel ring and the guard
lo_ = max(1, int(0.03 * n)); cand = list(range(lo_, g))
wmin = min(wid[i] for i in cand if wid[i] > 0)
hand_sl = [i for i in cand if 0 < wid[i] <= 1.35 * wmin]
grip_t = float(np.mean([zc[i] for i in hand_sl]))
# cutting edge = the convex side: the tip bends toward the spine (native x)
base = [pr[i][3] for i in range(g + 1, min(n, g + 5)) if pr[i][3] is not None]
tipc = V[V[:, 2] > 0.95 * L][:, :2].mean(axis=0)
bx = float(np.mean([b[0] for b in base])) if base else 0.0
bend = float(tipc[0] - bx)
if bend > 0:      # tip bends toward +x -> spine on +x -> edge on -x: turn half a turn about z so the edge is +x
    knife.data.transform(Matrix.Rotation(math.pi, 4, "Z")); knife.data.update(); V = kv()
REP["knife"] = {"len_m": CFG["len"], "guard_from_pommel_m": round(zc[g] / L * CFG["len"], 3),
                "handle_centre_from_pommel_m": round(grip_t / L * CFG["len"], 3), "handle_slices": len(hand_sl),
                "handle_width_min_m": round(wmin * s_seg, 4), "guard_width_m": round(wid[g] * s_seg, 4),
                "tip_bend_m": round(abs(bend) * s_seg, 4), "edge_rule": "convex side (tip bends toward the spine)"}
log("knife", REP["knife"])


def section(t, half):
    sl = V[np.abs(V[:, 2] - t) < half]
    if len(sl) < 6: return None, None
    c = np.median(sl[:, :2], axis=0)
    return c, float(np.median(np.linalg.norm(sl[:, :2] - c, axis=1)))


# slim the handle window to r (fingers must be able to close round it), blended out over 3 cm
r_t = CFG["r"] / s_seg
win = CFG["slim_win"] / s_seg; wgt = np.clip((win - np.abs(V[:, 2] - grip_t)) / (0.03 / s_seg), 0, 1)
r0s = []; V2 = V.copy()
for t in np.linspace(0, L, 80):
    m = (np.abs(V[:, 2] - t) < L / 160) & (wgt > 0)
    if m.sum() < 4: continue
    c_, r0 = section(t, L / 160)
    if c_ is None or r0 <= r_t: continue
    r0s.append(r0)
    k_ = 1 - (1 - r_t / r0) * wgt[m]
    V2[m, :2] = c_ + (V[m, :2] - c_) * k_[:, None]
knife.data.vertices.foreach_set("co", V2.astype(np.float32).ravel()); knife.data.update(); V = V2
cc, _ = section(grip_t, 0.012 / s_seg)
if cc is not None:
    knife.data.transform(Matrix.Translation((-cc[0], -cc[1], 0))); knife.data.update(); V = kv()
REP["knife"]["grip_radius_before_m"] = round(float(np.median(r0s)) * s_seg, 4) if r0s else None
REP["knife"]["grip_radius_m"] = CFG["r"]

# ================================================================ hands: fingers closed round each handle
gname = {g_.index: g_.name for g_ in body.vertex_groups}
dom = {}
for v in body.data.vertices:
    if v.groups:
        g_ = max(v.groups, key=lambda g_: g_.weight); dom.setdefault(gname[g_.group], []).append(v.index)
bwi = body.matrix_world.inverted(); bw3 = body.matrix_world.to_3x3(); bl3 = bwi.to_3x3()
GRIP_BACK = float(os.environ.get("GRIP_BACK", "0.3333"))
HANDS = {}
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE")
for S, matname in CFG["grips"]:
    chains = chains_of(S)
    assert all(f in chains for f in FING + ("Thumb",)), "rishal needs the full Mixamo finger chains (%s: %s)" % (S, list(chains))
    axis = (wpos(chains["Index"][0]) - wpos(chains["Pinky"][0])).normalized()       # knuckle row, toward the index
    fdir = (wpos(f"mixamorig:{S}Hand", tail=True) - wpos(f"mixamorig:{S}Hand")).normalized()
    k = sum((wpos(chains[f][0]) for f in FING), Vector()) / len(FING)
    tips = [wpos(chains[f][-1], tail=True) for f in FING]
    pn = axis.cross(fdir).normalized()
    if sum((t_ - k).dot(pn) for t_ in tips) < 0:
        pn = -pn
    curls = {}
    for f, ch in chains.items():
        pbs = [tgt.pose.bones[b] for b in ch]; base_ = [pb.matrix_basis.copy() for pb in pbs[:3]]
        def set_angles(angs, sg, pbs=pbs, base_=base_):
            for j in range(3):
                pbs[j].matrix_basis = base_[j] @ Matrix.Rotation(math.radians(angs[j]) * sg, 4, "X")
        def tip(pbs=pbs):
            bpy.context.view_layer.update(); return wm @ (pbs[3].head if len(pbs) > 3 else pbs[2].tail)
        set_angles((0, 0, 0), 1); t0 = tip(); set_angles((20, 20, 20), 1); t1 = tip(); set_angles((0, 0, 0), 1)
        curls[f] = (set_angles, 1 if (t1 - t0).dot(pn) > 0 else -1)
    dg = bpy.context.evaluated_depsgraph_get(); bv0 = BVHTree.FromObject(body, dg)
    o_ = bwi @ (k - pn * 0.003); hit = bv0.ray_cast(o_, (bl3 @ pn).normalized(), 0.2)
    palm_skin = (bw3 @ (hit[0] - o_)).length - 0.003 if hit[0] is not None else 0.02
    prox = sum(bn[ch[0]].length * wm.to_scale()[0] for f, ch in chains.items() if f != "Thumb") / len(FING)
    c = k - fdir * (prox * GRIP_BACK) + pn * (palm_skin + r_t + GAP)
    hb = f"mixamorig:{S}Hand"

    def gaps(idx, c=c, axis=axis):
        dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); evm = ev.to_mesh(); ds = []
        for i in idx:
            q_ = mw @ evm.vertices[i].co - c; along = q_.dot(axis)
            if abs(along) > 0.07 / s_seg: continue
            ds.append((q_ - axis * along).length - r_t)
        ev.to_mesh_clear(); return ds

    pg = gaps(dom.get(hb, []))
    if pg and min(pg) < GAP:
        c = c + pn * (GAP - min(pg))
    digits = {}
    for f, (fn, sg) in curls.items():
        ch = chains[f]; lim = (25, 35, 25) if f == "Thumb" else (95, 95, 55)
        angs = [0, 0, 0]; info = []
        for j in range(3):
            own = [i for b in ch[j:j + 1] + (ch[3:] if j == 2 else []) for i in dom.get(b, [])]
            dist = [i for b in ch[j:] for i in dom.get(b, [])]
            a_ok = 0; g_ok = None; seen_ok = False
            for a in range(-40 if f == "Thumb" else -10, lim[j] + 1, 2):
                angs[j] = a; fn(tuple(angs), sg); bpy.context.view_layer.update()
                if any(x < 0 for x in gaps(dist, c=c)):
                    if f == "Thumb" and not seen_ok:
                        continue
                    break
                seen_ok = True
                ds = gaps(own, c=c)
                if not ds:
                    a_ok = a; continue
                if min(ds) < GAP: break
                a_ok, g_ok = a, min(ds)
            angs[j] = a_ok; fn(tuple(angs), sg); bpy.context.view_layer.update()
            info.append({"flex_deg": a_ok, "gap_m": None if g_ok is None else round(g_ok * s_seg, 4)})
        ds = gaps([i for b in ch for i in dom.get(b, [])], c=c)
        digits[f] = {"flex_deg": list(angs), "joints": info, "closest_gap_m": round(min(ds) * s_seg, 4) if ds else None,
                     "verts_inside_handle": sum(1 for x in ds if x < 0)}
    HANDS[S] = {"axis": axis, "fdir": fdir, "c": c, "mat": matname, "hb": hb}
    REP.setdefault("grips", {})[S] = {"palm_skin_m": round(palm_skin * s_seg, 4), "digits": digits}
    log("grip", S, json.dumps({f: (d["flex_deg"], d["closest_gap_m"], d["verts_inside_handle"]) for f, d in digits.items()}))

# bake the rest pose (both fists)
bpy.ops.object.mode_set(mode="OBJECT")
mod = next(md for md in body.modifiers if md.type == "ARMATURE")
bpy.context.view_layer.objects.active = body
with bpy.context.temp_override(object=body, active_object=body, selected_objects=[body]):
    bpy.ops.object.modifier_apply(modifier=mod.name)
nm_ = body.modifiers.new("Armature", "ARMATURE"); nm_.object = tgt
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.update()

# ================================================================ place one knife copy per hand
props = []
for S, matname in CFG["grips"]:
    h = HANDS[S]
    ob = knife if S == "Right" else None
    if ob is None:
        ob = knife.copy(); ob.data = knife_base.copy(); bpy.context.scene.collection.objects.link(ob)
    else:
        knife_base = knife.data.copy()          # untouched native copy for the second hand
    for i, m in enumerate(ob.data.materials):
        if m:
            ob.data.materials[i] = m.copy(); ob.data.materials[i].name = matname
    if not ob.data.materials:
        ob.data.materials.append(bpy.data.materials.new(matname))
    bdir = -h["axis"]                                          # REVERSE grip: the blade leaves the little-finger side
    edge = h["fdir"] - bdir * h["fdir"].dot(bdir); edge.normalize()   # edge toward the knuckles (away from the wrist)
    Rm = Matrix((edge, bdir.cross(edge), bdir)).transposed().to_4x4()   # native x -> edge, z -> blade
    ob.data.transform(Matrix.Translation(h["c"]) @ Rm @ Matrix.Translation((0, 0, -grip_t))); ob.data.update()
    vg = ob.vertex_groups.new(name=h["hb"]); vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    P = np.array([v.co[:] for v in ob.data.vertices])
    tipw = Vector(P[int(np.argmax(P @ np.array(bdir[:])))])
    REP["grips"][S].update({"blade_dir": [round(x, 3) for x in bdir], "edge_dir": [round(x, 3) for x in edge],
                            "grip_centre": [round(x * s_seg, 4) for x in h["c"]], "tip": [round(x * s_seg, 4) for x in tipw],
                            "surface": surface(ob.data), "material": matname})
    props.append(ob)
    log("knife", S, "blade", tuple(round(x, 2) for x in bdir), "edge", tuple(round(x, 2) for x in edge))

# rest-pose clearance: body (hands excluded) to each knife
dg = bpy.context.evaluated_depsgraph_get()
excl = set()
for s_ in ("Right", "Left"):
    excl |= {b.name for b in bn[f"mixamorig:{s_}Hand"].children_recursive} | {f"mixamorig:{s_}Hand"}
eidx = {g_.index for g_ in body.vertex_groups if g_.name in excl}
for p in props:
    pv = BVHTree.FromObject(p, dg); mind = 9.0; n1 = 0
    for v in body.data.vertices:
        if any(g_.group in eidx and g_.weight >= 0.3 for g_ in v.groups): continue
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
cR, cL = HANDS["Right"]["c"], HANDS["Left"]["c"]
for i, (d, foc, dist) in enumerate(((Vector((0, -1, 0.15)), cR, 0.55), (Vector((-1, 0, 0.1)), cR, 0.55),
                                    (Vector((0, -1, 0.15)), cL, 0.55), (Vector((1, 0, 0.1)), cL, 0.55),
                                    (Vector((0.3, -1, 0.35)), ctr, 4.2), (Vector((-1, 0.6, 0.3)), ctr, 4.2))):
    cam = bpy.data.objects.new("c%d" % i, bpy.data.cameras.new("c%d" % i)); sc.collection.objects.link(cam)
    d = d.normalized(); cam.location = foc + d * (dist / s_seg)
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 50
    sc.camera = cam; sc.render.filepath = os.path.join(PILOT, "shots", "_v5_%s_grip_%d.png" % (FID, i))
    bpy.ops.render.render(write_still=True)
log(json.dumps(REP))
