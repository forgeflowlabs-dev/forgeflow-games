"""probe an old fighter GLB: bounds, head/hand bone heights, clips (frames), sockets, materials. usage: blender -b -P _old_probe.py -- <glb>"""
import sys, bpy, json
from mathutils import Vector
f = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
ms = [o for o in bpy.context.scene.objects if o.type == "MESH"]
wm = arm.matrix_world
pts = [m.matrix_world @ v.co for m in ms for v in m.data.vertices]
out = {"verts": len(pts), "tris": sum(len(p.vertices) - 2 for m in ms for p in m.data.polygons),
       "zmax": round(max(p.z for p in pts), 3), "xw": round(max(p.x for p in pts) - min(p.x for p in pts), 3),
       "bones": {b.name: [round(x, 3) for x in (wm @ b.head_local)] for b in arm.data.bones if b.name in ("head", "hand.R", "hand.L", "chest", "hips", "prop.R", "prop.L") or b.name.startswith("x_")},
       "mats": [m.name for o in ms for m in o.data.materials if m],
       "clips": {a.name: [round(a.frame_range[0]), round(a.frame_range[1])] for a in bpy.data.actions},
       "fps": bpy.context.scene.render.fps}
print("PROBE", json.dumps(out))
