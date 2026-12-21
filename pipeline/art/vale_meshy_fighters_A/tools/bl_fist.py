"""fighters_A 2026-12-18 (Hesmi): close the Meshy rig's open gauntlet hands into fists and bake that as the rest pose,
so every retargeted clip (finger channels dropped in bl_build) keeps the fists. Her rig has Thumb + Middle chains only
(the whole stone mitten is weighted to them). The flex direction is found from the geometry: the sign that brings the
middle fingertip toward the thumb tip (the palm side).
usage: blender -b -P bl_fist.py -- <fid> [m1,m2,m3 deg] [t2,t3 deg]
-> meshy/<fid>_v5a/rigged.glb + fist_report.json"""
import json, math, os, sys
import bpy, bmesh, numpy as np
from mathutils import Matrix, Vector

A = sys.argv[sys.argv.index("--") + 1:]
FID = A[0]
MID = [float(x) for x in (A[1] if len(A) > 1 else "80,95,70").split(",")]
THB = [float(x) for x in (A[2] if len(A) > 2 else "35,30").split(",")]
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(P, "meshy", "v4", FID, "rigged.glb"); OUTD = os.path.join(P, "meshy", FID + "_v5a"); os.makedirs(OUTD, exist_ok=True)
REP = {"fid": FID, "middle_deg": MID, "thumb_deg": THB}


def log(*a):
    print("[fist]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
tgt = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
wm = tgt.matrix_world
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE")
for pb in tgt.pose.bones:
    pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0)
bpy.context.view_layer.update()


def wp(n, tail=False):
    pb = tgt.pose.bones[n]; return wm @ (pb.tail if tail else pb.head)


def chain(side, f):
    return ["mixamorig:%sHand%s%d" % (side, f, i) for i in (1, 2, 3, 4) if "mixamorig:%sHand%s%d" % (side, f, i) in tgt.pose.bones]


def mesh_co():
    dg = bpy.context.evaluated_depsgraph_get(); ob = body.evaluated_get(dg); me = ob.to_mesh()
    co = np.array([(ob.matrix_world @ v.co)[:] for v in me.vertices]); ob.to_mesh_clear(); return co


faces = [tuple(p.vertices) for p in body.data.polygons]
co0 = mesh_co()


def normals(co):
    out = []
    for f in faces:
        a, b, c = co[f[0]], co[f[1]], co[f[2]]
        n = np.cross(b - a, c - a); out.append(n / (np.linalg.norm(n) + 1e-12))
    return np.array(out)


n0 = normals(co0)
for side in ("Right", "Left"):
    mid, th = chain(side, "Middle"), chain(side, "Thumb")
    tip_m = lambda: wp(mid[-1]) if len(mid) > 3 else wp(mid[2], tail=True)
    tip_t = lambda: wp(th[-1]) if len(th) > 3 else wp(th[2], tail=True)
    base = {n: tgt.pose.bones[n].matrix_basis.copy() for n in mid + th}

    def setm(angs, sg):
        for j in range(3):
            tgt.pose.bones[mid[j]].matrix_basis = base[mid[j]] @ Matrix.Rotation(math.radians(angs[j]) * sg, 4, "X")
        bpy.context.view_layer.update()

    def sett(angs, sg):
        for j in range(2):
            tgt.pose.bones[th[j + 1]].matrix_basis = base[th[j + 1]] @ Matrix.Rotation(math.radians(angs[j]) * sg, 4, "X")
        bpy.context.view_layer.update()
    tt = tip_t(); d = {}
    for sg in (1, -1):
        setm((20, 20, 20), sg); d[sg] = (tip_m() - tt).length
    setm((0, 0, 0), 1)
    sgm = min(d, key=d.get)
    setm(MID, sgm)
    tm = wp(mid[1]); dt = {}
    for sg in (1, -1):
        sett((20, 20), sg); dt[sg] = (tip_t() - tm).length
    sgt = min(dt, key=dt.get)
    sett(THB, sgt)
    REP[side] = {"middle_sign": sgm, "thumb_sign": sgt, "tip_to_thumb_m": round((tip_m() - tip_t()).length, 3)}
    log(side, json.dumps(REP[side]))

# skin check: faces flipped by the fist pose (normal turned > 120 deg) near the hands
co1 = mesh_co(); n1 = normals(co1)
moved = np.linalg.norm(co1 - co0, axis=1) > 1e-4
fm = np.array([any(moved[v] for v in f) for f in faces])
dots = (n0 * n1).sum(axis=1)
REP["faces_moved"] = int(fm.sum()); REP["faces_flipped"] = int(((dots < -0.5) & fm).sum())
log("faces moved", REP["faces_moved"], "flipped", REP["faces_flipped"])

# bake the rest pose
bpy.ops.object.mode_set(mode="OBJECT")
mod = next(md for md in body.modifiers if md.type == "ARMATURE")
bpy.context.view_layer.objects.active = body
with bpy.context.temp_override(object=body, active_object=body, selected_objects=[body]):
    bpy.ops.object.modifier_apply(modifier=mod.name)
nm_ = body.modifiers.new("Armature", "ARMATURE"); nm_.object = tgt
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode="OBJECT")
if tgt.animation_data: tgt.animation_data.action = None
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
bpy.ops.object.select_all(action="SELECT")
out = os.path.join(OUTD, "rigged.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=False, export_skins=True,
                          export_yup=True, export_apply=False, export_image_format="AUTO", export_materials="EXPORT")
REP["out"] = out; REP["out_bytes"] = os.path.getsize(out)
json.dump(REP, open(os.path.join(OUTD, "fist_report.json"), "w"), indent=1)
log("wrote", out)
