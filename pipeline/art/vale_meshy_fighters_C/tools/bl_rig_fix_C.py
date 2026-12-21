"""fighters_C (2026-12-18): repair a SCRAMBLED Meshy auto-rig (Ulkro). Measured on meshy/v4/ulkro/rigged.glb (three rigs,
two remeshes, all the same): the mixamo arm chain carries almost no skin (LeftArm 39 verts); the real arm skin sits on
duplicate chains Bone_023-027 / Bone_028-032 parented to the HEAD; the feet are skinned to Bone_011/012 and Bone_016/017
parented to the FOREARMS (a foot would follow the hand); there are no Foot / ToeBase bones; the hood is on Bone_021/022/
033-036 under the head.
Fix, by rest geometry only (no names assumed):
  1. Foot + ToeBase + Toe_End bones are added under each mixamo Leg: ankle at the top of the foot skin, ball 30 % back
     from the toe tip, toe tip at the front of the foot skin. The Leg's tail is moved to the ankle.
  2. Every vertex weight on an aux bone (Bone_*) is moved onto the nearest mixamo deform bone (point-to-segment, rest
     pose), keeping its weight value (so blends between neighbouring aux bones stay blends between mixamo bones).
  3. The aux bones are deleted.
usage: blender -b -P bl_rig_fix_C.py -- <fid>   (meshy/v4/<fid>/rigged.glb; original kept as rigged_meshy.glb)"""
import json, os, shutil, sys
import bpy
import numpy as np
from mathutils import Vector

FID = sys.argv[sys.argv.index("--") + 1]
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "meshy", "v4", FID)
src = os.path.join(D, "rigged.glb"); orig = os.path.join(D, "rigged_meshy.glb")
if not os.path.exists(orig):
    shutil.copyfile(src, orig)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=orig)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
body = max((o for o in bpy.data.objects if o.type == "MESH"), key=lambda o: len(o.data.vertices))
AW = arm.matrix_world; AWi = AW.inverted()
rep = {"fighter": FID}

gn = {g.index: g.name for g in body.vertex_groups}
P = np.array([(body.matrix_world @ v.co)[:] for v in body.data.vertices])
dom = np.array([gn[max(v.groups, key=lambda g: g.weight).group] if v.groups else "" for v in body.data.vertices])
aux = [b.name for b in arm.data.bones if b.name.startswith("Bone_")]

# ---------------------------------------------------------------- 1. feet
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT"); eb = arm.data.edit_bones
feet = {}
for S, sg in (("Left", 1), ("Right", -1)):
    if ("mixamorig:%sFoot" % S) in eb:
        continue
    leg = eb["mixamorig:%sLeg" % S]
    low = (P[:, 2] < 0.15) & (np.sign(P[:, 0]) == sg)
    F = P[low]
    if len(F) < 20:
        rep[S] = "no foot skin found"; continue
    cx = float(np.median(F[:, 0]))
    ank_band = F[(F[:, 2] > 0.09)]
    ank = Vector((cx, float(np.median(ank_band[:, 1])) if len(ank_band) else float(np.median(F[:, 1])), 0.15))
    yf, yb = float(F[:, 1].min()), float(F[:, 1].max())          # forward is -Y in Blender (glTF +Z)
    ball = Vector((cx, yf + 0.30 * (yb - yf), 0.05)); toe = Vector((cx, yf, 0.03))
    leg.tail = AWi @ ank
    f = eb.new("mixamorig:%sFoot" % S); f.head = AWi @ ank; f.tail = AWi @ ball; f.parent = leg; f.use_connect = False
    t = eb.new("mixamorig:%sToeBase" % S); t.head = AWi @ ball; t.tail = AWi @ toe; t.parent = f; t.use_connect = False
    e = eb.new("mixamorig:%sToe_End" % S); e.head = AWi @ toe; e.tail = AWi @ (toe + Vector((0, -0.03, 0))); e.parent = t
    feet[S] = {"ankle": [round(x, 3) for x in ank], "ball": [round(x, 3) for x in ball], "toe": [round(x, 3) for x in toe]}
rep["feet"] = feet
# hip joints: Ulkro's Meshy rig puts LeftUpLeg at the front-centre of the pelvis (0.00,-0.19,1.11) while the right one
# is at (-0.12,-0.07,1.11). If the pair is >4 cm from mirror-symmetric, move both to the mirrored mean of the
# thigh-skin centre line (thigh tops stay where the skin is).
L, R = eb["mixamorig:LeftUpLeg"], eb["mixamorig:RightUpLeg"]
lh, rh = AW @ L.head, AW @ R.head
if (lh - Vector((-rh.x, rh.y, rh.z))).length > 0.04:
    # keep the joint that sits in line with the spine (front-back) and mirror it; the thigh-skin median is useless
    # here (the skirt is skinned to the thighs and pulls it out to 19 cm)
    sy = (AW @ eb["mixamorig:Spine"].head).y
    good = lh if abs(lh.y - sy) < abs(rh.y - sy) else rh
    hz, hx, hy = 0.5 * (lh.z + rh.z), abs(good.x), good.y
    rep["hips_before"] = {"L": [round(x, 3) for x in lh], "R": [round(x, 3) for x in rh]}
    L.head = AWi @ Vector((hx, hy, hz)); R.head = AWi @ Vector((-hx, hy, hz))
    rep["hips_after"] = {"L": [round(hx, 3), round(hy, 3), round(hz, 3)], "R": [round(-hx, 3), round(hy, 3), round(hz, 3)]}
bpy.ops.object.mode_set(mode="OBJECT")
for S in feet:
    for n in ("Foot", "ToeBase"):
        if body.vertex_groups.get("mixamorig:%s%s" % (S, n)) is None:
            body.vertex_groups.new(name="mixamorig:%s%s" % (S, n))

# ---------------------------------------------------------------- 2. move aux weights onto the nearest mixamo bone
deform = [b for b in arm.data.bones if b.name.startswith("mixamorig:") and not b.name.endswith(("_End", "HeadTop_End"))
          and b.name in body.vertex_groups]
def _tail(b):   # Meshy's Head bone is 6 cm long: measure the head along its full length up to HeadTop_End
    end = next((c for c in b.children if c.name.endswith("_End")), None)
    return (AW @ end.head_local) if end is not None else (AW @ b.tail_local)


segs = [(b.name, np.array((AW @ b.head_local)[:]), np.array(_tail(b)[:])) for b in deform]
H = np.array([s[1] for s in segs]); T = np.array([s[2] for s in segs]); D_ = T - H
L2 = np.maximum((D_ ** 2).sum(1), 1e-9)
HEAD_Z = float((AW @ arm.data.bones["mixamorig:Head"].head_local).z)
REACH = np.array([0.10 if s[0] == "mixamorig:Head" else 0.0 for s in segs])   # Head: 0.09 + 0.10 = 19 cm


FAR = float(os.environ.get("FAR", 0.09))   # farther than this from every limb/torso bone = an accessory (the quiver)


def nearest(p):
    t = np.clip(((p - H) * D_).sum(1) / L2, 0, 1)
    d = np.linalg.norm(H + D_ * t[:, None] - p, axis=1)
    if p[2] >= HEAD_Z:
        d = d - REACH                       # the hood (above the head base only, so the collar stays on the chest): measured 9-18 cm from the head axis, gap at 18-21, quiver beyond 21
    i = int(np.argmin(d))
    if d[i] > FAR and p[2] > 0.9:           # above the hips and far from every limb: strapped to the chest (quiver)
        return "mixamorig:Spine2"           # below the hips the boots simply take the nearest foot / toe bone
    return segs[i][0]


gi = {g.name: g for g in body.vertex_groups}
aux_idx = {gi[n].index: n for n in aux if n in gi}
moved = {}
for v in body.data.vertices:
    p = P[v.index]
    add = {}
    for g in list(v.groups):
        if g.group in aux_idx and g.weight > 0:
            tgt = nearest(p); add[tgt] = add.get(tgt, 0.0) + g.weight
            moved.setdefault(aux_idx[g.group], {}).setdefault(tgt, 0); moved[aux_idx[g.group]][tgt] += 1
    for tgt, w in add.items():
        gi[tgt].add([v.index], w, "ADD")
# leg-skinned verts below the new ankle go to the foot (the leg skin ends at 0.16 m on Ulkro)
for S in feet:
    lg = gi["mixamorig:%sLeg" % S]
    for v in body.data.vertices:
        if P[v.index][2] < 0.12 and any(g.group == lg.index for g in v.groups):
            w = next(g.weight for g in v.groups if g.group == lg.index)
            lg.remove([v.index]); gi["mixamorig:%sFoot" % S].add([v.index], w, "ADD")
# split each foot into Foot / ToeBase by the ball line (2 cm blend)
for S, fd in feet.items():
    fg, tg = gi["mixamorig:%sFoot" % S], gi["mixamorig:%sToeBase" % S]
    by = fd["ball"][1]
    for v in body.data.vertices:
        w = next((g.weight for g in v.groups if g.group == fg.index), 0.0)
        if w <= 0:
            continue
        s = float(np.clip((by - P[v.index][1]) / 0.04 + 0.5, 0, 1))   # 0 behind the ball .. 1 in front of it
        if s > 0:
            fg.add([v.index], w * (1 - s), "REPLACE"); tg.add([v.index], w * s, "ADD")
for n in aux:
    if n in gi:
        body.vertex_groups.remove(gi[n])
rep["aux_moved"] = moved

# ---------------------------------------------------------------- 3. delete the aux bones
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT"); eb = arm.data.edit_bones
for n in aux:
    if n in eb:
        eb.remove(eb[n])
bpy.ops.object.mode_set(mode="OBJECT")
# normalise every vertex's weights to 1
for v in body.data.vertices:
    s = sum(g.weight for g in v.groups)
    if s > 0:
        for g in v.groups:
            g.weight /= s

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=src, export_format="GLB", export_animations=False, export_skins=True, export_yup=True,
                          export_apply=False, export_image_format="AUTO", export_materials="EXPORT")
json.dump(rep, open(os.path.join(D, "rig_fix.json"), "w"), indent=1)
print("[rigfixC]", json.dumps({k: rep[k] for k in ("feet",)}), {k: v for k, v in moved.items()})
