import bpy,sys
from mathutils import Vector
def arm_of(path, guess):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path, guess_original_bind_pose=guess)
    a=[o for o in bpy.context.scene.objects if o.type=='ARMATURE'][0]
    out={}
    for n in ['mixamorig:RightArm','mixamorig:RightForeArm','mixamorig:LeftArm','mixamorig:RightUpLeg','mixamorig:Spine']:
        b=a.data.bones.get(n)
        if b: out[n]=tuple(round(x,2) for x in (a.matrix_world.to_3x3()@(b.tail_local-b.head_local)).normalized())
    return out
for p,g in [("build/_clips/anim_idle.glb",False),("build/_clips/anim_slash1.glb",False),("meshy/ardit/running_armature.glb",True),("F:/assets/meshy-characters/_web_mixamo_pack/knight/base.glb",True)]:
    print("REST",p,arm_of(p,g))
