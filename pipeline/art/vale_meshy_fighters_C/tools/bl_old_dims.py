"""old model numbers: head bone height, idle box (catalog scale applied later). usage: blender -b -P bl_old_dims.py -- fid..."""
import bpy, sys, json, os
from mathutils import Vector
out = {}
for fid in sys.argv[sys.argv.index("--") + 1:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "build", "_old", fid + ".glb"))
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    names = [b.name for b in arm.data.bones]
    hb = next(n for n in names if n.lower() in ("head", "mixamorig:head"))
    act = next((a for a in bpy.data.actions if a.name.startswith("idle")), None)
    if act: arm.animation_data.action = act
    bpy.context.scene.frame_set(1); bpy.context.view_layer.update()
    hz = (arm.matrix_world @ arm.pose.bones[hb].head).z
    dg = bpy.context.evaluated_depsgraph_get(); lo = Vector((9, 9, 9)); hi = -lo
    tris = 0
    for o in bpy.context.scene.objects:
        if o.type != "MESH": continue
        me = o.evaluated_get(dg).to_mesh(); tris += sum(len(p.vertices) - 2 for p in me.polygons)
        for v in me.vertices:
            w = o.matrix_world @ v.co; lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
        o.evaluated_get(dg).to_mesh_clear()
    out[fid] = {"head_z": round(hz, 3), "box_whd": [round(hi.x - lo.x, 3), round(hi.z - lo.z, 3), round(hi.y - lo.y, 3)],
                "bones": len(names), "tris": tris, "bone_names_sample": names[:12],
                "clips": sorted(a.name for a in bpy.data.actions)}
print("OLDDIMS", json.dumps(out))
