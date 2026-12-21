"""Blender: import a rigged GLB, print bone tree + bounds, render front/side views with bones overlaid.
usage: blender -b -P bl_inspect.py -- <in.glb> <out_prefix>
"""
import sys, math, bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, outp = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.context.view_layer.update()
pts = [m.matrix_world @ Vector(c) for m in meshes for c in m.bound_box]
mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
print("BOUNDS", tuple(round(v, 3) for v in mn), tuple(round(v, 3) for v in mx))
wm = arm.matrix_world
for b in arm.data.bones:
    h = wm @ b.head_local
    t = wm @ b.tail_local
    print("BONE", b.name, "parent=", b.parent.name if b.parent else None, "head", tuple(round(v, 3) for v in h),
          "len", round((t - h).length, 3))
# vertex group sizes for odd bones
m = meshes[0]
cnt = {g.name: 0 for g in m.vertex_groups}
idx = {g.index: g.name for g in m.vertex_groups}
for v in m.data.vertices:
    for g in v.groups:
        if g.weight > 0.3:
            cnt[idx[g.group]] += 1
print("VGROUPS", {k: v for k, v in cnt.items() if not k.startswith("mixamorig:") or v < 30})

# render
scn = bpy.context.scene
for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "BLENDER_WORKBENCH"):
    try:
        scn.render.engine = eng; break
    except TypeError:
        pass
scn.render.engine = "BLENDER_WORKBENCH"
scn.display.shading.light = "STUDIO"
scn.display.shading.color_type = "TEXTURE"
scn.render.resolution_x, scn.render.resolution_y = 700, 900
arm.show_in_front = True
arm.data.display_type = "STICK"
h = mx.z - mn.z
c = (mn + mx) / 2
cam_d = bpy.data.cameras.new("c"); cam_d.type = "ORTHO"; cam_d.ortho_scale = h * 1.15
cam = bpy.data.objects.new("c", cam_d); scn.collection.objects.link(cam); scn.camera = cam
for name, direc in (("front", Vector((0, -1, 0))), ("side", Vector((1, 0, 0)))):
    cam.location = c + direc * 10
    cam.rotation_euler = (direc * -1).to_track_quat("-Z", "Y").to_euler()
    scn.render.filepath = f"{outp}_{name}.png"
    bpy.ops.render.render(write_still=True)
