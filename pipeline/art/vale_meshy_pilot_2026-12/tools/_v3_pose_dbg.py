import bpy, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[sys.argv.index("--") + 1])
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
ad = arm.animation_data
print("tracks", [t.name for t in ad.nla_tracks][:20], "action", ad.action.name if ad.action else None)
for name in ("idle", "run"):
    act = bpy.data.actions.get(name) or next((a for a in bpy.data.actions if a.name.startswith(name + "_") or a.name == name), None)
    print("ACTION", name, act and act.name)
    if not act: continue
    for t in ad.nla_tracks: t.mute = True
    ad.action = act
    try: ad.action_slot = act.slots[0]
    except Exception: pass
    fr = act.frame_range
    for f in (fr[0], (fr[0]+fr[1])/2):
        bpy.context.scene.frame_set(int(f))
        for b in ("upper_arm.L", "forearm.L", "upper_arm.R", "forearm.R", "spine", "chest"):
            pb = arm.pose.bones.get(b)
            if pb: print(name, int(f), b, "head", tuple(round(c,2) for c in (arm.matrix_world @ pb.head)), "tail", tuple(round(c,2) for c in (arm.matrix_world @ pb.tail)))
