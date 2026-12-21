"""Per clip, the lowest world z of each material's vertices (cm) over all frames. usage: blender -b -P bl_lowest_by_mat.py -- <glb> [clips,..]"""
import bpy, sys, json
import numpy as np
a = sys.argv[sys.argv.index("--") + 1:]; f = a[0]; want = a[1].split(",") if len(a) > 1 else None
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE"); body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
me = body.data; vm = np.zeros(len(me.vertices), int)
for p in me.polygons: vm[list(p.vertices)] = p.material_index
names = [m.name for m in me.materials]; dg = bpy.context.evaluated_depsgraph_get(); res = {}
for act in bpy.data.actions:
    n = act.name.split("|")[-1]
    if want and n not in want: continue
    arm.animation_data.action = act
    if act.slots: arm.animation_data.action_slot = act.slots[0]
    f0, f1 = map(int, act.frame_range); lo = {}
    for fr in range(f0, f1 + 1):
        bpy.context.scene.frame_set(fr); ob = body.evaluated_get(dg); em = ob.to_mesh()
        co = np.empty(len(em.vertices) * 3); em.vertices.foreach_get("co", co); ob.to_mesh_clear(); z = (co.reshape(-1, 3) @ np.array(body.matrix_world)[:3, :3].T)[:, 2] + body.matrix_world.translation.z
        for i, nm in enumerate(names):
            m = vm == i
            if m.any():
                v = float(z[m].min()) * 100
                if nm not in lo or v < lo[nm][0]: lo[nm] = (round(v, 1), fr - f0)
    res[n] = lo
print("[low]", json.dumps(res))
