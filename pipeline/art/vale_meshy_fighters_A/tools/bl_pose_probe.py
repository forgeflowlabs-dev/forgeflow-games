"""per clip: chest facing yaw (deg, 0 = the rest facing) and hand/foot positions (forward, right, up in m, rest facing
frame) at chosen u. usage: blender -b -P bl_pose_probe.py -- <glb> clip:u ..."""
import bpy, sys, math, json
from mathutils import Vector
A = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=A[0])
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
wm = arm.matrix_world
def fwd_of(name):
    b = arm.pose.bones[name]; return (wm.to_3x3() @ (b.matrix.to_3x3() @ Vector((0, 0, 1)))).normalized()
arm.animation_data.action = None
for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
bpy.context.view_layer.update()
F0 = fwd_of("chest"); F0.z = 0; F0.normalize(); R0 = Vector((-F0.y, F0.x, 0))  # left-handed? only used for sign
print("rest chest fwd", tuple(round(x, 2) for x in F0))
for it in A[1:]:
    c, u = it.split(":"); u = float(u)
    act = bpy.data.actions.get(c) or next(a for a in bpy.data.actions if a.name.startswith(c))
    arm.animation_data.action = act
    f0, f1 = act.frame_range; f = f0 + u * (f1 - f0); bpy.context.scene.frame_set(int(round(f))); bpy.context.view_layer.update()
    F = fwd_of("chest"); F.z = 0; F.normalize()
    yaw = math.degrees(math.atan2(F0.cross(F).z, F0.dot(F)))
    root = wm @ arm.pose.bones["hips"].head
    def rel(n):
        p = wm @ arm.pose.bones[n].head - root; return (round(p.dot(F0), 2), round(p.dot(R0), 2), round((wm @ arm.pose.bones[n].head).z, 2))
    print(json.dumps({"clip": c, "u": u, "chest_yaw": round(yaw), "handR": rel("hand.R"), "handL": rel("hand.L"), "footR": rel("foot.R"), "footL": rel("foot.L")}))
