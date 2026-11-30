"""Render contact-sheet cells for the Mixamo clip groups (Blender headless, Workbench).

  blender --background --python tools/cast/render_sheets.py -- <group> [<group> ...] [--force]
  python tools/cast/compose_sheets.py <group> ...        (labels + layout -> qc/sheet_<group>.png)

Each clip is shown on the pack's own X Bot mesh (identical skeleton and rest, so this
is exactly the source motion), 7 evenly spaced frames, first and last included.
A red bar is drawn along the sword axis of the right fist (Pinky1 -> Index1 knuckle line,
the axis a gripped hilt lies on) so a swing reads even at thumbnail size, and the camera
follows the hips on the ground plane only, so a clip that travels stays in frame and a
death that falls is seen falling. Cells: tools/cast/_work/cells/<group>/<idx>_<k>.png.
"""
import bpy, sys, os, json, math
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
CELLS = os.path.join(HERE, "_work", "cells")
ROOT = r"F:\games\forgeflow-games-assets\_downloaded\mixamo\animations"
P = "mixamorig:"
NCOL = 7
RES = (176, 224)

SS, PSS, GS, AX = "Sword_and_Shield_Pack", "Pro_Sword_and_Shield_Pack", "Great_Sword_Pack", "Pro_Melee_Axe_Pack"
INJ, LOC, ADV = "Male_Injured_Pack", "Male_Locomotion_Pack", "Action_Adventure_Pack"


def s(*names):
    return [(SS, "sword and shield " + n) for n in names]


def g(*names):
    return [(GS, "great sword " + n) for n in names]


def a(*names):
    return [(AX, "standing " + n) for n in names]


GROUPS = {
    "ss_attack_a": s("attack", "attack (2)", "attack (3)", "attack (4)", "kick", "power up"),
    "ss_attack_b": s("slash", "slash (2)", "slash (3)", "slash (4)", "slash (5)", "casting"),
    "ss_defense": s("block", "block (2)", "block idle", "impact", "impact (2)", "impact (3)"),
    "ss_death_idle": s("death", "death (2)", "idle", "idle (2)", "idle (3)", "idle (4)"),
    "ss_move_a": s("walk", "walk (2)", "run", "run (2)", "strafe", "strafe (2)"),
    "ss_move_b": s("strafe (3)", "strafe (4)", "turn", "turn (2)", "180 turn", "180 turn (2)"),
    "ss_misc": s("jump", "jump (2)", "crouch block idle", "casting (2)") + [(PSS, "draw sword 1"), (PSS, "draw sword 2")],
    "gs_attack_a": g("attack", "slash", "slash (2)", "slash (3)", "slash (4)", "slash (5)"),
    "gs_attack_b": g("high spin attack", "jump attack", "slide attack", "kick", "kick (2)", "power up"),
    "gs_defense": g("blocking", "blocking (2)", "blocking (3)", "impact", "impact (2)", "impact (3)"),
    "gs_death_idle": [(GS, "two handed sword death"), (GS, "two handed sword death (2)")] + g("impact (4)", "idle", "idle (2)", "idle (3)"),
    "gs_move": g("walk", "run", "strafe", "strafe (2)", "strafe (3)", "strafe (4)"),
    "gs_misc": g("idle (4)", "idle (5)", "turn", "180 turn", "jump") + [(GS, "draw a great sword 1")],
    "axe_attack_a": a("melee attack horizontal", "melee attack backhand", "melee attack downward", "melee attack 360 high", "melee attack 360 low", "melee run jump attack"),
    "axe_attack_b": a("melee combo attack ver. 1", "melee combo attack ver. 2", "melee combo attack ver. 3", "melee attack kick ver. 1", "melee attack kick ver. 2", "taunt battlecry"),
    "axe_react": a("block idle", "block react large", "react large from left", "react large from right", "react large gut", "taunt chest thump"),
    "axe_move": a("idle", "walk forward", "walk back", "walk left", "walk right", "run back"),
    "axe_misc": a("run forward", "turn left 90", "turn right 90", "idle looking ver. 1", "disarm over shoulder") + [(AX, "unarmed idle")],
    "injured_a": [(INJ, "injured " + n) for n in ("idle", "hurting idle", "stumble idle", "walk", "walk backwards", "run")],
    "injured_b": [(INJ, "injured " + n) for n in ("turn left", "turn right", "run backwards", "wave idle", "standing jump", "walk left turn")],
    "loco": [(LOC, n) for n in ("idle", "walking", "left strafe walking", "right strafe walking", "left strafe", "right strafe")],
    "adventure": [(ADV, n) for n in ("falling to roll", "hard landing", "run to stop", "idle", "idle (3)", "stand to cover")],
    # z_ groups: close-ups (4 frames, front view, bigger cells) for the finalists
    "z_guard": s("idle (4)", "block idle", "block", "block (2)") + [(GS, "great sword idle (2)"), (AX, "standing block idle")],
    "z_hits": s("impact", "impact (2)", "impact (3)") + [(GS, "great sword impact (2)"), (GS, "great sword impact (3)"), (AX, "standing block react large")],
}


def setup_scene():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x, sc.render.resolution_y = RES
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "OBJECT"
    sc.display.shading.show_shadows = True
    sc.display.shading.show_cavity = False
    sc.render.image_settings.file_format = "PNG"
    sc.world = bpy.data.worlds.new("w") if not sc.world else sc.world
    try:
        sc.display.shading.background_type = "VIEWPORT"
        sc.display.shading.background_color = (0.82, 0.80, 0.76)
    except Exception:
        pass
    bpy.ops.mesh.primitive_plane_add(size=40)
    gp = bpy.context.active_object
    gp.color = (0.55, 0.48, 0.38, 1)
    bpy.ops.mesh.primitive_cube_add(size=1)
    blade = bpy.context.active_object
    blade.name = "blade"
    blade.color = (0.85, 0.08, 0.05, 1)
    blade.dimensions = (0.03, 0.03, 0.80)
    bpy.ops.object.transform_apply(scale=True)
    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.2
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam, blade, gp


def place_blade(arm, blade):
    mw = arm.matrix_world
    pb = arm.pose.bones
    hand = mw @ pb[P + "RightHand"].head
    i1 = mw @ pb[P + "RightHandIndex1"].head
    p1 = mw @ pb[P + "RightHandPinky1"].head
    m1 = mw @ pb[P + "RightHandMiddle1"].head
    axis = (i1 - p1).normalized()
    grip = (hand + m1) * 0.5
    centre = grip + axis * 0.40
    rot = axis.to_track_quat("Z", "Y")
    blade.matrix_world = Matrix.Translation(centre) @ rot.to_matrix().to_4x4()


def render_group(group, force):
    out_dir = os.path.join(CELLS, group)
    os.makedirs(out_dir, exist_ok=True)
    meta_path = os.path.join(out_dir, "meta.json")
    clips = GROUPS[group]
    if os.path.exists(meta_path) and not force:
        print("SKIP", group)
        return
    meta = []
    for idx, (pack, name) in enumerate(clips):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        cam, blade, gp = setup_scene()
        sc = bpy.context.scene
        # the pack's X Bot carries the mesh; the clip FBX carries the action on the same skeleton
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=os.path.join(ROOT, pack, "X Bot.fbx"))
        xbot = next(o for o in bpy.data.objects if o.type == "ARMATURE" and o not in before)
        for o in bpy.data.objects:
            if o.type == "MESH" and o.parent == xbot:
                o.color = (0.72, 0.74, 0.78, 1) if "Surface" in o.name else (0.25, 0.25, 0.28, 1)
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=os.path.join(ROOT, pack, name + ".fbx"))
        src = next(o for o in bpy.data.objects if o.type == "ARMATURE" and o not in before)
        act = src.animation_data.action
        if xbot.animation_data is None:
            xbot.animation_data_create()
        xbot.animation_data.action = act
        try:
            xbot.animation_data.action_slot = act.slots[0]
        except Exception:
            pass
        bpy.data.objects.remove(src)
        f0, f1 = [int(round(x)) for x in act.frame_range]
        ncol = 4 if group.startswith("z_") else NCOL
        frames = [round(f0 + (f1 - f0) * k / (ncol - 1)) for k in range(ncol)]
        for k, f in enumerate(frames):
            sc.frame_set(f)
            hips = xbot.matrix_world @ xbot.pose.bones[P + "Hips"].head
            tgt = Vector((hips.x, hips.y, 0.95))
            # 3/4 front-right view (the rig faces -Y; its right side is -X)
            eye = tgt + (Vector((-1.2, -4.2, 0.35)) if group.startswith("z_") else Vector((-2.4, -3.6, 0.55)))
            cam.location = eye
            cam.rotation_euler = (tgt - eye).to_track_quat("-Z", "Y").to_euler()
            place_blade(xbot, blade)
            sc.render.filepath = os.path.join(out_dir, "%02d_%d.png" % (idx, k))
            bpy.ops.render.render(write_still=True)
        meta.append({"idx": idx, "pack": pack, "name": name, "frames": frames, "fps": sc.render.fps})
        print("CELLS", group, idx, name)
    with open(meta_path, "w") as fh:
        json.dump(meta, fh, indent=1)


argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
force = "--force" in argv
groups = [x for x in argv if not x.startswith("--")] or list(GROUPS)
for grp in groups:
    render_group(grp, force)
