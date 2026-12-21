"""where does the weapon come closest to the body? usage: blender -b -P bl_near_probe.py -- <glb> <prop material> clip:frame ..."""
import sys, bpy, numpy as np
from mathutils.kdtree import KDTree
a = sys.argv[sys.argv.index("--") + 1:]; glb, pm = a[0], a[1]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=glb)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE"); body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mi = [i for i, m in enumerate(body.data.materials) if m and (m.name.startswith(pm) or m.name == "accent")]
wv = set(v for p in body.data.polygons if p.material_index in mi for v in p.vertices)
W = np.array(sorted(wv)); isw = np.zeros(len(body.data.vertices), bool); isw[W] = True
gn0 = {g.index: g.name for g in body.vertex_groups}
for v in body.data.vertices:
    if v.groups and gn0.get(max(v.groups, key=lambda g: g.weight).group, "") in ("hand.R", "mixamorig:RightHand"): isw[v.index] = True
gn = {g.index: g.name for g in body.vertex_groups}
dom = [gn.get(max(v.groups, key=lambda g: g.weight).group, "?") if v.groups else "?" for v in body.data.vertices]
for it in a[2:]:
    clip, fr = it.split(":"); fr = int(fr)
    tr = next((t for t in arm.animation_data.nla_tracks if t.name == clip), None) if arm.animation_data else None
    act = bpy.data.actions.get(clip) or next((x for x in bpy.data.actions if x.name.startswith(clip)), None)
    arm.animation_data_create(); arm.animation_data.action = act
    for t in arm.animation_data.nla_tracks: t.mute = True
    f0 = int(act.frame_range[0]); bpy.context.scene.frame_set(f0 + fr)
    dg = bpy.context.evaluated_depsgraph_get(); ob = body.evaluated_get(dg); me = ob.to_mesh()
    co = np.array([(ob.matrix_world @ v.co)[:] for v in me.vertices]); ob.to_mesh_clear()
    kd = KDTree(int((~isw).sum())); idx = np.nonzero(~isw)[0]
    for k, i in enumerate(idx): kd.insert(co[i], k)
    kd.balance()
    # weapon vert -> nearest body vert; weapon vert position along the weapon (0 = pommel end, 1 = tip)
    Wc = co[W]; ax = Wc[np.argmax(Wc[:, 2])] - Wc[np.argmin(Wc[:, 2])]
    res = []
    for j, p in enumerate(Wc):
        c, k, d = kd.find(p); res.append((d, j, idx[k]))
    res.sort()
    tipv = W[np.argmax(np.linalg.norm(Wc - Wc.mean(0), axis=1))]
    print(f"== {clip} frame {fr} ({act.name})")
    for d, j, bi in res[:6]:
        Wp = co[W[~np.isin(W, np.nonzero(isw & ~np.isin(np.arange(len(isw)), W))[0])]] if False else Wc
        c0 = Wc.mean(0); u_, s_, vt = np.linalg.svd(Wc - c0); A = vt[0]; pr = (Wc - c0) @ A
        tt = (pr[j] - pr.min()) / (pr.max() - pr.min())
        print("  %.2f cm  weapon v%d  body v%d %s  along-weapon %.2f (0/1 = ends)" % (d * 100, W[j], bi, dom[bi], tt))
