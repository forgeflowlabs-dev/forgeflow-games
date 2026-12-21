import bpy, sys, math
from mathutils import Vector
f = sys.argv[sys.argv.index("--") + 1]; cx, cy, cz = map(float, sys.argv[sys.argv.index("--") + 2:sys.argv.index("--") + 5])
P = r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_pilot_2026-12"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=P + rf"\meshy\{f}\rigged.glb")
c = Vector((cx, cy, cz))
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.012, location=c)
s = bpy.context.object; m = bpy.data.materials.new("red"); m.diffuse_color = (1, 0, 0, 1); s.data.materials.append(m)
sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.color_type = "MATERIAL"
sc.display.shading.show_xray = True; sc.display.shading.xray_alpha = 0.55
sc.render.resolution_x = sc.render.resolution_y = 700
for name, d in (("front", Vector((0, -1, 0))), ("side", Vector((-1, 0, 0)))):
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam)
    cam.location = c + d * 0.6; cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 85
    sc.camera = cam
    sc.render.filepath = P + rf"\shots\_dbg_hand_{f}_{name}.png"; bpy.ops.render.render(write_still=True)
