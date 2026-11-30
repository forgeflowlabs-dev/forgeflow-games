
import bpy, sys
from pathlib import Path
glb = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\colosseum\tools\mixamo_meshes\retiarius.glb")
fbx = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\colosseum\tools\mixamo_upload\retiarius.fbx")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(glb))
# strip materials / images for small Mixamo upload
for mat in list(bpy.data.materials):
    bpy.data.materials.remove(mat)
for img in list(bpy.data.images):
    bpy.data.images.remove(img)
# remove armatures if any
for obj in list(bpy.data.objects):
    if obj.type == 'ARMATURE':
        bpy.data.objects.remove(obj, do_unlink=True)
fbx.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.fbx(
    filepath=str(fbx),
    use_selection=False,
    apply_scale_options='FBX_SCALE_ALL',
    object_types={'MESH'},
    use_mesh_modifiers=True,
    mesh_smooth_type='FACE',
    add_leaf_bones=False,
    bake_anim=False,
    path_mode='STRIP',
    embed_textures=False,
)
print("EXPORT_OK", fbx, fbx.stat().st_size)
