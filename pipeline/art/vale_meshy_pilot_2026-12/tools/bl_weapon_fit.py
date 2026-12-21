"""Weapon fit on a built GLB, the same metric for any variant (2026-12-17): per clip, the smallest distance from any
spear / pavise / bow vertex to the body vertices that do not carry it (right forearm+hand+fingers excluded for the spear,
left forearm+hand+fingers excluded for the pavise and the bow), and the number of frames under 1 cm.
usage: blender -b -P bl_weapon_fit.py -- <glb> <out.json>"""
import bpy, os, json, sys
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree
a = sys.argv[sys.argv.index("--") + 1:]; f, outp = a[0], a[1]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
me = body.data; gn = {g.index: g.name for g in body.vertex_groups}
def mask(pfx):
    mi = {i for i, m in enumerate(me.materials) if m and m.name.startswith(pfx)}; m = np.zeros(len(me.vertices), bool)
    for p in me.polygons:
        if p.material_index in mi: m[list(p.vertices)] = True
    return m
PROPS = [(k, mask("prop_" + k), sd) for k, sd in (("spear", "R"), ("pavise", "L"), ("bow", "L"))]
PROPS = [x for x in PROPS if x[1].any()]
anyp = np.zeros(len(me.vertices), bool)
for _, m, _s in PROPS: anyp |= m
def side(s):
    return np.array([any(gn[g.group].endswith("." + s) and any(k in gn[g.group] for k in ("forearm", "hand")) or
                         (gn[g.group].startswith("x_") and gn[g.group].endswith("_" + s.lower()) and g.weight > 0.3) for g in v.groups) for v in me.vertices])
EX = {"R": side("R"), "L": side("L")}
def part(i):   # the body vertex group with the largest weight (where the near miss is)
    v = me.vertices[i]; return gn[max(v.groups, key=lambda g: g.weight).group] if len(v.groups) else "?"
dg = bpy.context.evaluated_depsgraph_get(); res = {}
for act in bpy.data.actions:
    arm.animation_data.action = act
    if act.slots: arm.animation_data.action_slot = act.slots[0]
    f0, f1 = map(int, act.frame_range); r = {k: [9.0, 0, None, None] for k, _, _ in PROPS}
    MS = dict((k, m) for k, m, _s in PROPS); ps = [9.0, None] if "spear" in MS and "pavise" in MS else None
    for fr in range(f0, f1 + 1):
        bpy.context.scene.frame_set(fr)
        ob = body.evaluated_get(dg); em = ob.to_mesh()
        co = np.empty(len(em.vertices) * 3); em.vertices.foreach_get("co", co); ob.to_mesh_clear(); co = co.reshape(-1, 3)
        if ps is not None:   # pavise vs spear (both weapons, every vertex)
            Sv = co[MS["spear"]]; kd2 = KDTree(len(Sv))
            for i, v in enumerate(Sv): kd2.insert(Vector(v), i)
            kd2.balance(); d2 = min(kd2.find(Vector(v))[2] for v in co[MS["pavise"]])
            if d2 < ps[0]: ps = [d2, fr - f0]
        for k, m, sd in PROPS:
            W = co[m][::2]; keep = ~(EX[sd] | anyp); idx = np.nonzero(keep)[0]
            lo, hi = W.min(0) - 0.05, W.max(0) + 0.05; sel = np.all((co[idx] > lo) & (co[idx] < hi), axis=1); idx = idx[sel]
            if not len(idx): continue
            kd = KDTree(len(W))
            for i, v in enumerate(W): kd.insert(Vector(v), i)
            kd.balance(); ds = [kd.find(Vector(co[i]))[2] for i in idx]; j = int(np.argmin(ds)); d = ds[j]
            r[k][1] += d < 0.01
            if os.environ.get('FIT_TRACE') == act.name.split('|')[-1]: print('[trace]', k, fr - f0, round(d * 100, 2), part(int(idx[j])), [round(float(x), 3) for x in co[idx[j]]])
            if d < r[k][0]: r[k][0], r[k][2], r[k][3] = d, fr - f0, part(int(idx[j]))
    out = {}
    if ps is not None:
        out["pavise_to_spear_gap_min_cm"] = round(ps[0] * 100, 2); out["pavise_to_spear_min_at"] = ps[1]
    for k, (d, n, fr, pt) in r.items():
        out[k + "_gap_min_cm"] = round(d * 100, 2); out[k + "_frames_under_1cm"] = n; out[k + "_min_at"] = [fr, pt]
    res[act.name.split("|")[-1]] = out
json.dump(res, open(outp, "w"), indent=1); print("[fit]", json.dumps(res))
