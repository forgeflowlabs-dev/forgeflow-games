import bpy,sys
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\driftwake\tools")
import blender_retarget as RT
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath="meshy/ardit/rigged.glb")
tgt=[o for o in bpy.context.scene.objects if o.type=='ARMATURE'][0]
before=set(bpy.context.scene.objects)
bpy.ops.import_scene.gltf(filepath="build/_clips/anim_slash1.glb", guess_original_bind_pose=False)
src=[o for o in bpy.context.scene.objects if o.type=='ARMATURE' and o not in before][0]
print("TGT action before", tgt.animation_data and tgt.animation_data.action)
act=RT.retarget_action(src,tgt,"attack1")
cb=act.layers[0].strips[0].channelbag(act.slots[0])
fc=[f for f in cb.fcurves if 'RightArm"' in f.data_path]
for f in fc: 
    vals=[k.co[1] for k in f.keyframe_points]; print("FC",f.data_path,f.array_index,len(vals),round(min(vals),3),round(max(vals),3))
sc=bpy.context.scene
for fr in (0,10,20):
    sc.frame_set(fr); print("TF",fr,tgt.pose.bones['mixamorig:RightArm'].rotation_quaternion)
