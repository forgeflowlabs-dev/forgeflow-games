import bpy,sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[-1], guess_original_bind_pose=False)
for o in bpy.context.scene.objects:
    ad=o.animation_data
    print("OBJ",o.name,o.type, ad and ad.action, ad and [t.name for t in ad.nla_tracks], o.matrix_world.to_scale())
for a in bpy.data.actions:
    print("ACT",a.name,a.frame_range, len(a.slots))
arm=[o for o in bpy.context.scene.objects if o.type=='ARMATURE'][0]
sc=bpy.context.scene
for f in (0,10,20):
    sc.frame_set(f); print("F",f, arm.pose.bones['mixamorig:RightArm'].matrix.to_euler())
