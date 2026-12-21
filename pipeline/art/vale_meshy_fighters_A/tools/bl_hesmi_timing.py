"""Hesmi strike timing measured on the EXPORTED clips (independent of the build's retime bookkeeping): the strike
frame is found again with the same rule per clip (punch: fist stops; reach: fist furthest ahead of the hips; down:
hand / stamping foot lowest after its highest), u = frame / last frame, and the in-game hit time is u / 0.4 * impact
(the game shows 0.4 of the clip at the impact: attack windup / attackSpeed, cast castTime, 0.25 s when instant).
usage: blender -b -P bl_hesmi_timing.py -- <raw glb> <catalog json> <out json>"""
import bpy, sys, json
from mathutils import Vector

A = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30     # the clips are authored at 30 fps: import at 30 so every frame is a real key
bpy.ops.import_scene.gltf(filepath=A[0])
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE"); wm = arm.matrix_world
cat = json.load(open(A[1], encoding="utf-8")); fd = next(x for x in cat["fighters"] if x["id"] == "hesmi")
wind = fd["attack"]["windup"] / fd["base"]["attackSpeed"]
ct = {r: (fd["kit"][k].get("castTime") or 0.0) for k, r in (("a1", "cast_a1"), ("a2", "cast_a2"), ("a3", "cast_a3"), ("ult", "cast_ult"))}
SPEC = {"attack1": ("R", "punch", wind), "attack2": ("L", "reach", wind), "cast_a1": ("R", "down", ct["cast_a1"]),
        "cast_a2": ("R", "punch", ct["cast_a2"]), "cast_a3": ("Foot", "down", ct["cast_a3"]), "cast_ult": ("R", "down", ct["cast_ult"])}
rows = []
for role, (h, mode, imp) in SPEC.items():
    act = bpy.data.actions[role]; arm.animation_data.action = act
    f0, f1 = (int(round(x)) for x in act.frame_range)
    def path(b):
        out = []
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f); out.append(wm @ arm.pose.bones[b].head)
        return out
    if h == "Foot":
        c = [path("foot.L"), path("foot.R")]; pos = max(c, key=lambda q: max(v.z for v in q) - min(v.z for v in q))
    else:
        pos = path("hand." + h)
    hp = path("hips"); n = len(pos) - 1
    sp = [0.0] + [(pos[i] - pos[i - 1]).length for i in range(1, n + 1)]
    win = range(0, int(0.75 * n) + 1)
    if mode == "reach":
        k = max(win, key=lambda i: -(pos[i] - hp[i]).y)
    elif mode == "down":
        top = max(win, key=lambda i: pos[i].z); zmin = min(pos[i].z for i in range(top, int(0.75 * n) + 1))
        k = next(i for i in range(top, n + 1) if pos[i].z <= zmin + 0.02)
    else:
        pk = max(win, key=lambda i: sp[i]); k = next((i for i in range(pk, n + 1) if sp[i] < 0.5 * sp[pk]), pk)
    e = imp if imp > 0.02 else 0.25
    u = k / n; game = u / 0.4 * e; one = e / 0.4 / n
    rows.append({"clip": role, "frames": n + 1, "strike_frame": k, "strike_u": round(u, 3), "impact_s": round(e, 3),
                 "strike_in_game_s": round(game, 3), "diff_ms": round((game - e) * 1000), "one_frame_ms": round(one * 1000),
                 "within_one_frame": abs(game - e) <= one + 1e-6, "rule": mode, "instant_cast": imp <= 0.02})
    print(json.dumps(rows[-1]), flush=True)
json.dump(rows, open(A[2], "w"), indent=1)
