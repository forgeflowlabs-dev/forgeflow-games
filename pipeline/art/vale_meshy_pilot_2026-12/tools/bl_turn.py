"""Neutral 4-view render of a GLB (front / right / back / left), even light, for concept-vs-model comparison.
usage: blender -b -P bl_turn.py -- <in.glb> <out_prefix> [res=768]   -> <out_prefix>_{front,right,back,left}.png
Front = the glTF +Z facing direction (Blender -Y after import)."""
import math, sys
import bpy
from mathutils import Vector

A = sys.argv[sys.argv.index("--") + 1:]
SRC, OUTP = A[0], A[1]; RES = int(A[2]) if len(A) > 2 else 768
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
ms = [o for o in bpy.data.objects if o.type == "MESH"]
pts = [o.matrix_world @ Vector(c) for o in ms for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
ctr = (lo + hi) / 2; h = hi.z - lo.z
sc = bpy.context.scene
for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try:
        sc.render.engine = eng; break
    except TypeError:
        pass
sc.render.resolution_x = RES; sc.render.resolution_y = RES; sc.render.film_transparent = False
sc.view_settings.view_transform = "Standard"
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND"); bg.inputs[0].default_value = (0.62, 0.62, 0.64, 1); bg.inputs[1].default_value = 1.0
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 2.2
sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); cam.data.type = "ORTHO"; cam.data.ortho_scale = max(h, hi.x - lo.x, hi.y - lo.y) * 1.08
sc.collection.objects.link(cam); sc.camera = cam
for name, ang in (("front", 0), ("right", 90), ("back", 180), ("left", 270)):
    a = math.radians(ang)
    d = Vector((-math.sin(a), -math.cos(a), 0))      # front camera at -Y looking +Y; right = the character's right (-X)
    d = Vector((math.sin(a) * -1, -math.cos(a), 0)) if False else d
    cam.location = ctr + d * 10
    cam.rotation_euler = (math.radians(90), 0, math.atan2(d.x, -d.y))
    sun.rotation_euler = (math.radians(50), 0, math.atan2(d.x, -d.y) + math.radians(25))
    sc.render.filepath = f"{OUTP}_{name}.png"
    bpy.ops.render.render(write_still=True)
print("[turn] done", OUTP)
