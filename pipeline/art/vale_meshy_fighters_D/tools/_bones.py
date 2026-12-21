import sys, bpy
f = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
print("BONES", len(arm.data.bones), [b.name.replace("mixamorig:", "") for b in arm.data.bones])
for o in bpy.context.scene.objects:
    if o.type == "MESH": print("MESH", o.name, len(o.data.vertices), len(o.data.polygons), [m.name for m in o.data.materials])
