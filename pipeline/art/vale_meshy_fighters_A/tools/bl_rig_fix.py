"""fighters_B (2026-12-17): Meshy SmartRig hands -> Mixamo hands.
Measured on Sukri's rig (meshy/sukri/rigged.glb): no mixamorig finger bones; the fingers are skinned to aux chains
(Bone_0xx) under an aux palm bone that hangs off the FOREARM, so the fingers would not follow the wrist in any clip.
Fix: the palm bone (forearm child with >= 4 four-bone chains) is re-parented under mixamorig:<S>Hand (rest kept), and
its chains renamed mixamorig:<S>Hand{Thumb,Index,Middle,Ring,Pinky}1..4 by rest geometry: the thumb is the chain whose
root is nearest the wrist, the index the finger whose root is nearest the thumb tip, then by distance from the index.
usage: blender -b -P bl_rig_fix.py -- <fid>   (meshy/<fid>/rigged.glb; original kept as rigged_meshy.glb)"""
import json, os, shutil, sys
import bpy
FID = sys.argv[sys.argv.index("--") + 1]
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "meshy", "v4", FID)   # fighters_A layout: meshy/v4/<fid>/
src = os.path.join(D, "rigged.glb"); orig = os.path.join(D, "rigged_meshy.glb")
if not os.path.exists(orig):
    shutil.copyfile(src, orig)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=orig)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
rep = {}
if any("HandIndex1" in b.name for b in arm.data.bones):
    rep["note"] = "Mixamo fingers already present: nothing to do"
else:
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode="EDIT"); eb = arm.data.edit_bones
    def chain(b):
        out = [b]
        while len(out[-1].children) == 1:
            out.append(out[-1].children[0])
        return out
    for S in ("Left", "Right"):
        fa, hd = eb["mixamorig:%sForeArm" % S], eb["mixamorig:%sHand" % S]
        palm = None
        for c in fa.children:
            ch = [chain(x) for x in c.children]
            if sum(1 for x in ch if len(x) >= 3) >= 4:
                palm = c; chains = [x for x in ch if len(x) >= 3]
        if palm is None:
            rep[S] = "no aux palm found"; continue
        wrist = hd.head
        th = min(chains, key=lambda x: (x[0].head - wrist).length)
        rest = [x for x in chains if x is not th]
        ttip = th[-1].tail
        idx = min(rest, key=lambda x: (x[0].head - ttip).length)
        rest.sort(key=lambda x: (x[0].head - idx[0].head).length)
        names = {}
        for fname, ch in zip(("Thumb", "Index", "Middle", "Ring", "Pinky"), [th] + rest):
            for i, b in enumerate(ch[:4]):
                new = "mixamorig:%sHand%s%d" % (S, fname, i + 1); names[b.name] = new; b.name = new
        palm.parent = hd; palm.use_connect = False
        rep[S] = {"palm": palm.name, "renamed": names}
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in bpy.data.objects:      # vertex groups follow bone renames only through the armature: rename them too
        if o.type == "MESH":
            for S in ("Left", "Right"):
                for old, new in (rep.get(S, {}) or {}).get("renamed", {}).items() if isinstance(rep.get(S), dict) else []:
                    g = o.vertex_groups.get(old)
                    if g: g.name = new
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=src, export_format="GLB", export_animations=False, export_skins=True, export_yup=True,
                          export_apply=False, export_image_format="AUTO", export_materials="EXPORT")
json.dump(rep, open(os.path.join(D, "rig_fix.json"), "w"), indent=1)
print("[rigfix]", json.dumps(rep))
