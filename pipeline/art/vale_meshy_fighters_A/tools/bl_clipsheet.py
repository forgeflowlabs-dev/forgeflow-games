"""render clip poses of a built fighter (workbench, textured) for eyeballing authored keys.
usage: blender -b -P bl_clipsheet.py -- <glb> <out_prefix> <clip:u,u,..> [<clip:u,..> ...] [--yaw=30] [--pitch=10]
-> <out_prefix>_<clip>.png (one row per clip)"""
import sys, os, math
import bpy
from mathutils import Vector
a = sys.argv[sys.argv.index("--") + 1:]
glb, out = os.path.abspath(a[0]), os.path.abspath(a[1])
yaw = float(next((x.split("=")[1] for x in a if x.startswith("--yaw=")), "30"))
pitch = float(next((x.split("=")[1] for x in a if x.startswith("--pitch=")), "10"))
specs = [x for x in a[2:] if not x.startswith("--")]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
for o in [o for o in bpy.context.scene.objects if o.type == "MESH" and not any(o.data.materials)]:
    bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.color_type = "TEXTURE"
sc.display.shading.light = "STUDIO"; sc.render.resolution_x = 420; sc.render.resolution_y = 560
sc.render.film_transparent = False
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = "ORTHO"; cam.data.ortho_scale = 3.6
y, p = math.radians(yaw), math.radians(pitch)
d = Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))
tgt = Vector((0, 0, 1.15)); cam.location = tgt + d * 8
cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
ad = arm.animation_data or arm.animation_data_create()
for t in list(ad.nla_tracks): ad.nla_tracks.remove(t)
for spec in specs:
    clip, us = spec.split(":"); us = [float(u) for u in us.split(",")]
    act = bpy.data.actions.get(clip)
    if act is None:
        print("[sheet] no clip", clip); continue
    ad.action = act
    try:
        ad.action_slot = act.slots[0]
    except Exception:
        pass
    f0, f1 = act.frame_range
    for i, u in enumerate(us):
        sc.frame_set(int(round(f0 + (f1 - f0) * u)))
        sc.render.filepath = f"{out}_{clip}_{i}.png"; bpy.ops.render.render(write_still=True)
    print("[sheet]", clip, f0, f1)
