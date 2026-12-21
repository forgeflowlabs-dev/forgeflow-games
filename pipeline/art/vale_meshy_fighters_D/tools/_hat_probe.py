import bpy, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=r"meshy/tunlan_v5a/rigged.glb")
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE"); body = [o for o in bpy.data.objects if o.type == "MESH"]
s = 1.526 / (arm.matrix_world @ arm.data.bones["mixamorig:Head"].head_local).z
o = max(body, key=lambda x: len(x.data.vertices)); pm = {i for i, m in enumerate(o.data.materials) if m and m.name.startswith("prop")}; keep = sorted({v for p in o.data.polygons if p.material_index not in pm for v in p.vertices}); dg = bpy.context.evaluated_depsgraph_get(); me = o.evaluated_get(dg).to_mesh(); P = np.array([(o.matrix_world @ me.vertices[i].co)[:] for i in keep]) * s
hd = np.array((arm.matrix_world @ arm.data.bones["mixamorig:Head"].head_local)[:]) * s
sh = np.array((arm.matrix_world @ arm.data.bones["mixamorig:RightArm"].head_local)[:]) * s
for dz in (0.0, 0.05, 0.08, 0.10, 0.12, 0.15, 0.2, 0.25, 0.3):
    m = np.abs(P[:, 2] - (hd[2] + dz)) < 0.012
    r = np.linalg.norm(P[m, :2] - hd[:2], axis=1)
    print("dz %.2f z %.2f n %d rmax %.3f r90 %.3f" % (dz, hd[2] + dz, m.sum(), r.max() if m.any() else 0, np.percentile(r, 90) if m.any() else 0))
print("head", hd.round(3), "R shoulder", sh.round(3), "top", P[:, 2].max().round(3))
print("DBG", len(keep), len(o.data.vertices), arm.matrix_world.to_scale()[:], o.matrix_world.to_scale()[:], np.array([v.co[:] for v in o.data.vertices]).max(axis=0), [m.name for m in o.data.materials], o.parent)
