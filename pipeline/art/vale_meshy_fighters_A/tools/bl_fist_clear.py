"""fighters_A (Hesmi, no held weapon): per clip, the closest the stone fists (vertices weighted mostly to a hand or its
fingers) come to the head, neck and torso surface (vertices weighted mostly to head / neck / chest / spine). A fist
through the torso shows as ~0 cm; an inside-shell parity test was tried and dropped (the shell is open where the arms
join: noise). Also the lowest body vertex per clip (ground contact).
usage: blender -b -P bl_fist_clear.py -- <raw glb> <out json>"""
import bpy, sys, json
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

A = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30     # the clips are authored at 30 fps: import at 30 so every frame is a real key
bpy.ops.import_scene.gltf(filepath=A[0])
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
body = max((o for o in bpy.context.scene.objects if o.type == "MESH"), key=lambda o: len(o.data.vertices))
gn = {g.index: g.name for g in body.vertex_groups}
dom = [(gn.get(max(v.groups, key=lambda g: g.weight).group, "") if v.groups else "") for v in body.data.vertices]
FIST = {s: np.array([d == "hand." + s or (d.startswith("x_") and d.endswith("_" + s.lower())
                     and any(f in d for f in ("thumb", "index", "middle", "ring", "pinky"))) for d in dom]) for s in "RL"}
CORE = np.array([d in ("head", "neck", "chest", "spine", "x_spinemid") for d in dom])   # hips left out: the robe skirt hangs by the fists
ARMV = np.array([any(k in d for k in ("hand.", "forearm.", "upper_arm.")) or (d.startswith("x_") and d[-2:] in ("_r", "_l")
                 and any(f in d for f in ("thumb", "index", "middle", "ring", "pinky"))) for d in dom])
print("fist verts R/L", FIST["R"].sum(), FIST["L"].sum(), "core", CORE.sum())
res = {}
for act in bpy.data.actions:
    arm.animation_data.action = act
    f0, f1 = (int(x) for x in act.frame_range)
    best = {"R": (9.0, None), "L": (9.0, None)}; low = (9.0, -9.0)
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get(); ob = body.evaluated_get(dg); me = ob.to_mesh()
        co = np.array([(ob.matrix_world @ v.co)[:] for v in me.vertices])
        zmin = float(co[:, 2].min()); low = (min(low[0], zmin), max(low[1], zmin))
        kd = KDTree(int(CORE.sum()))
        for i, c in enumerate(co[CORE]): kd.insert(c, i)
        kd.balance()
        for s in "RL":
            for c in co[FIST[s]]:
                _, _, dist = kd.find(c)
                if dist < best[s][0]: best[s] = (dist, f)
        ob.to_mesh_clear()
    res[act.name] = {"frames": f1 - f0 + 1, "fistR_to_core_cm": round(best["R"][0] * 100, 2), "at_R": best["R"][1],
                     "fistL_to_core_cm": round(best["L"][0] * 100, 2), "at_L": best["L"][1],
                     "lowest_vertex_cm_min_max": [round(low[0] * 100, 1), round(low[1] * 100, 1)]}
    print(act.name, json.dumps(res[act.name]), flush=True)
json.dump(res, open(A[1], "w"), indent=1)
