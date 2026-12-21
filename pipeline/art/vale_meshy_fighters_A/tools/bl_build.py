"""VALE Meshy pilot, Blender build: Meshy mixamo-rig -> VALE_BIPED_1 fighter GLB with clips, props and sockets.

usage: blender -b -P bl_build.py -- <fighter>

1. import meshy/<f>/rigged.glb (Meshy auto-rig, skeleton_template mixamo, include_fingers)
2. retarget free Mixamo clips (F:\\assets\\meshy-characters\\_web_mixamo_pack\\anims, Mixamo licence) and the
   Meshy-bundled run/walk onto it with driftwake's world-space retarget (blender_retarget.py); finger bones are
   kept at their modelled loose-fist rest in every clip (the mesh was generated as a grip fist)
3. measure the right fist (and left for Ardit), author the grip: prop.R bone at the fist centre, its +Y along
   the measured knuckle-row axis; props are built along +Y with the GRIP at their local origin
4. rename to VALE_BIPED_1 (CONTRACT §12), add root / prop / x_ socket bones, accent material
5. export build/<f>/<f>_raw.glb + build/<f>/grip.json (measured numbers)
"""
import json, math, os, sys
import bpy, bmesh
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
PILOT = os.path.dirname(HERE)
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\driftwake\tools")
import blender_retarget as RT  # noqa: E402

FID = sys.argv[sys.argv.index("--") + 1]
_av = sys.argv[sys.argv.index("--") + 1:]
SRC = _av[1] if len(_av) > 1 else FID      # Meshy source folder (re-roll: vashil_v2 / marund_v2), output stays FID
ANIMS = os.path.join(PILOT, "build", "_clips")  # skin-added copies of the F: pack (tools/add_skin.py)
MESHY = os.path.join(PILOT, "meshy", SRC)
OUT = os.path.join(PILOT, "build", FID)
os.makedirs(OUT, exist_ok=True)

# role -> source (file, is_meshy_bundled)
CLIPS = {
    "idle": "anim_idle.glb", "idle_lobby": "anim_idle.glb",
    "run": os.environ.get("RUNCLIP", "anim_run.glb"), "walk": os.environ.get("WALKCLIP", "anim_walk.glb"),
    "attack1": "anim_slash1.glb", "attack2": "anim_slash2.glb",
    "cast_a1": "anim_cast1.glb", "cast_a2": "anim_cast2.glb", "cast_a3": "anim_interact.glb",
    "cast_ult": "anim_finisher.glb", "death": "anim_death.glb", "recall": "anim_crouch.glb",
    "victory": "anim_jump.glb", "channel": "anim_block.glb", "stunned": "anim_hit.glb",
    "dash": "anim_dodge.glb", "taunt": "anim_parry.glb",
}
if FID == "marund":
    CLIPS.pop("taunt")
    CLIPS["domefall_leap"] = "anim_jump.glb"

PROPS = {"ardit": ["spear", "pavise"], "vashil": ["rod", "halo"], "marund": ["maul"]}.get(FID, [])
# v3 (Ardit's last attempt): the spear and the shield are part of the Meshy mesh (tools/v3_weapons.py)
V4 = SRC.startswith("dunsom_v4") or SRC.endswith("_v5a")   # (+ v5a 2026-12-17: Ardit / Lisvel route A, grade OFF) v4 (BUILD_SPEC_2026-12-16): meshy-7.5 multi-view, rich 4K texture
V3 = SRC.endswith("_v3") or SRC.endswith("_v5a") or SRC in ("dunsom_v4b", "dunsom_v4a")   # v4b: the staff is part of the mesh -> the v3 weapon method
# v4a (route A, 2026-12-17): v4 body + the separate Meshy lamp-staff prop, gripped and made rigid on the hand by
# tools/bl_prop_a.py (material "lampstaff") -> the same v3x weapon method as v4b
# v3x (2026-12-16, Lisvel + Dunsom): the same method for ONE hand-held weapon, configured per fighter in its own
# module (tools/v3x_weapons.py) so Ardit's v3_weapons pipeline stays exactly as it was
V3X = SRC in ("lisvel_v3", "dunsom_v3", "dunsom_v4b", "dunsom_v4a", "lisvel_v5a") + ("burdam_v5a", "ervet_v5a", "hesmi_v5a")   # fighters_A: the v3x method
# fighters_A 2026-12-18: Hesmi fights with her stone fists (no held prop): no weapon method; her attack and spell clips
# are Meshy animation-library actions on her own rig (meshy/hesmi_v5a/lib_*.glb, tools/meshy_v4.py animate), each
# trimmed and retimed so its strike lands on 0.4 of the clip (the game applies the hit at 0.4: render/actors.ts)
HESMI = SRC == "hesmi_v5a"
HESMI_RETIME = {}
if HESMI:
    V3 = V3X = False
    CLIPS.update({"attack1": "@lib_rhook.glb", "attack2": "@lib_lhook.glb", "cast_a1": "@lib_plant.glb",
                  "cast_a2": "@lib_shoulder.glb", "cast_a3": "@lib_stomp.glb", "cast_ult": "@lib_slam.glb"})
    CLIPS.pop("taunt", None); CLIPS.pop("walk", None)   # not in her catalog entry
    # role -> (hand that strikes | None, window start, window end as fractions of the source clip, output frames)
    # output frames N: the game plays the clip so its 0.4 point lands on the impact (attack windup/attackSpeed =
    # 0.245/0.62 = 0.395 s; Plant Shard castTime 0.3; Felled Shard 0.35), so N = impact/0.4 * 30 keeps natural speed
    # mode "punch": strike = the fist stops (speed falls under half its peak); "down": the hand reaches its lowest point
    # after its highest; "reach": the fist's furthest point ahead of the hips (a hook's contact: measured on the left
    # hook, the fist is 0.69 m ahead at source frame 7 and keeps swinging round behind her to frame 10, where "punch"
    # had put the hit)
    HESMI_RETIME = {"attack1": ("Right", "punch", 0.0, 1.0, 30), "attack2": ("Left", "reach", 0.0, 1.0, 30),
                    "cast_a1": ("Right", "down", 0.0, 1.0, 23), "cast_ult": ("Right", "down", 0.0, 1.0, 26),
                    "cast_a2": ("Right", "punch", 0.0, 0.30, 20), "cast_a3": ("Foot", "down", 0.0, 1.0, 20)}
    # casts with castTime 0 / 0.1 still land on 0.4: the game shows 0.4 of a cast clip over the cast state
    # (render: cast_* time = 0.4 * dur * elapsed / stateDuration, 0.25 s when instant), so the shove's arms and
    # the stomp's foot also strike at 0.4
if V3:
    sys.path.insert(0, HERE)
    if V3X:
        import v3x_weapons as V3W
        V3W.setup(SRC)
        CLIPS.update(V3W.BASE_CLIPS[V3W.SRC])
    else:
        import v3_weapons as V3W
        V3W.PROPMAT = SRC.endswith("_v5a")   # v5a: spear + pavise are separate props (materials prop_spear / prop_pavise)
        # body base only: the spear arm is authored (v3_weapons.thrusts); the Mixamo finisher twists the torso into the
        # held shield (measured 47 body vertices inside it), so the ult uses the calm idle body too
        CLIPS["attack1"] = CLIPS["attack2"] = CLIPS["cast_ult"] = "anim_idle.glb"
    PROPS = []


def log(*a):
    print("[build]", FID, *a, flush=True)


def is_finger(n):
    return ("Hand" in n and any(k in n for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))) or n.startswith("Bone_")


# ---------------------------------------------------------------- import target
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(MESHY, "rigged.glb"))
tgt = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
tgt.name = "VALE_" + FID
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
body.name = FID + "_body"
if tgt.animation_data:
    tgt.animation_data.action = None
target_objs = set(bpy.context.scene.objects)
bpy.context.view_layer.update()
log("bones", len(tgt.data.bones), "verts", len(body.data.vertices))
SEG = V3W.segment(tgt, body, log) if V3 else None


# ---------------------------------------------------------------- retarget clips
def import_src(path):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path, guess_original_bind_pose=False)
    new = [o for o in bpy.context.scene.objects if o not in before]
    arm = next(o for o in new if o.type == "ARMATURE")
    return arm, new



ALIGN = ("Arm", "ForeArm", "Hand", "UpLeg", "Leg")


def retarget_rest_matched(src_arm, tgt_arm, clip_name):
    """driftwake's world-space delta-from-rest retarget (blender_retarget.py), with ONE change: the target's reference
    pose is the target rig bent into the SOURCE's rest stance (Mixamo T-pose) instead of its own A-pose rest. The
    delta-from-rest transfer is only valid when both rests are the same physical pose: from the A-pose rest a
    'hang the arms down' delta overshoots by the A-pose angle and the arms swing behind the body (seen on the first
    build). Arms, forearms, hands, thighs and shins are swung (minimal rotation) onto the source rest directions."""
    act_src = src_arm.animation_data.action
    f0, f1 = int(act_src.frame_range[0]), int(act_src.frame_range[1])
    shared = [n for n in RT._hier_order(tgt_arm) if n in src_arm.data.bones and n in tgt_arm.pose.bones and not is_finger(n)]
    m_s = src_arm.matrix_world.to_3x3().normalized(); m_s_inv = m_s.inverted()
    m_t = tgt_arm.matrix_world.to_3x3().normalized(); m_t_inv = m_t.inverted()
    rest_s = {n: src_arm.data.bones[n].matrix_local.to_3x3() for n in shared}
    rest_t = {n: tgt_arm.data.bones[n].matrix_local.to_3x3() for n in shared}
    parent_of = {}
    for n in shared:
        p = tgt_arm.data.bones[n].parent
        while p is not None and p.name not in rest_t:
            p = p.parent
        parent_of[n] = p.name if p else None
    # T(n): target bone orientation (armature space) in the source's rest stance
    T = {}
    for n in shared:
        p = parent_of[n]
        cur = (T[p] @ rest_t[p].inverted() @ rest_t[n]) if p else rest_t[n].copy()
        if n.split(":")[-1].replace("Left", "").replace("Right", "") in ALIGN:
            want = m_t_inv @ m_s @ (rest_s[n] @ Vector((0, 1, 0)))
            have = cur @ Vector((0, 1, 0))
            cur = have.rotation_difference(want).to_matrix() @ cur
        T[n] = cur
    hips = "mixamorig:Hips"
    ratio = RT._hip_height(tgt_arm) / RT._hip_height(src_arm)
    src_w3 = src_arm.matrix_world.to_3x3(); tgt_w3_inv = tgt_arm.matrix_world.to_3x3().inverted()
    scn = bpy.context.scene
    deps = bpy.context.evaluated_depsgraph_get()
    zs = []
    for f in range(f0, f1 + 1):
        scn.frame_set(f); deps.update()
        zs.append((src_w3 @ src_arm.pose.bones[hips].matrix.translation).z)
    zs.sort(); hips_base_w = zs[len(zs) // 2]
    tgt_arm.animation_data_create()
    act = bpy.data.actions.new(clip_name); act.use_fake_user = True
    tgt_arm.animation_data.action = act
    for pb in tgt_arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    for f in range(f0, f1 + 1):
        scn.frame_set(f); deps.update()
        Wt = {}
        for n in shared:
            Ws = src_arm.pose.bones[n].matrix.to_3x3().normalized()
            D = m_s @ Ws @ rest_s[n].inverted() @ m_s_inv            # world delta from the source rest
            Wt[n] = m_t_inv @ D @ m_t @ T[n]                         # target armature-space orientation
        for n in shared:
            p = parent_of[n]
            if p:
                B = rest_t[n].inverted() @ rest_t[p] @ Wt[p].inverted() @ Wt[n]
            else:
                B = rest_t[n].inverted() @ Wt[n]
            pb = tgt_arm.pose.bones[n]
            pb.rotation_quaternion = B.to_quaternion()
            pb.keyframe_insert("rotation_quaternion", frame=f, group=n)
        z = (src_w3 @ src_arm.pose.bones[hips].matrix.translation).z
        local = rest_t[hips].inverted() @ (tgt_w3_inv @ Vector((0.0, 0.0, (z - hips_base_w) * ratio)))
        pbh = tgt_arm.pose.bones[hips]; pbh.location = local
        pbh.keyframe_insert("location", frame=f, group=hips)
    return act

actions = {}
for role, src in CLIPS.items():
    path = os.path.join(MESHY, src[1:]) if src.startswith("@") else os.path.join(ANIMS, src)
    arm, new = import_src(path)
    if not arm.animation_data or not arm.animation_data.action:
        # glTF import puts the clip on the NLA / as an unassigned action: take the newest action
        acts = [a for a in bpy.data.actions if a.users >= 0]
        arm.animation_data_create()
        arm.animation_data.action = acts[-1]
    a = arm.animation_data.action
    act = retarget_rest_matched(arm, tgt, role)
    # fingers keep the modelled grip fist (rest) in every clip: drop their retargeted channels
    keep = []
    try:
        fcs = list(act.fcurves)
        coll = act.fcurves
    except AttributeError:  # Blender 5 slotted actions
        cb = act.layers[0].strips[0].channelbag(act.slots[0])
        fcs = list(cb.fcurves)
        coll = cb.fcurves
    dropped = 0
    for fc in fcs:
        bn = fc.data_path.split('"')[1] if '"' in fc.data_path else ""
        if is_finger(bn):
            coll.remove(fc); dropped += 1
    if role in ("run", "walk", "idle", "idle_lobby"):
        # seamless loop: spread the last-key-to-first-key mismatch linearly over the cycle (measured 10-16 cm foot pop
        # on the Mixamo run before this), so pose(end) == pose(0)
        try:
            fcs2 = list(act.fcurves)
        except AttributeError:
            fcs2 = list(act.layers[0].strips[0].channelbag(act.slots[0]).fcurves)
        f_lo, f_hi = act.frame_range
        for fc in fcs2:
            kp = fc.keyframe_points
            if len(kp) < 3:
                continue
            d = kp[0].co[1] - kp[-1].co[1]
            for k in kp:
                u = (k.co[0] - f_lo) / max(1e-6, f_hi - f_lo)
                k.co[1] += d * u; k.handle_left[1] += d * u; k.handle_right[1] += d * u
            fc.update()
    actions[role] = act
    fr = act.frame_range
    log(f"clip {role:<14} <- {src:<22} frames {int(fr[0])}-{int(fr[1])} finger-channels dropped {dropped}")
    for o in new:
        bpy.data.objects.remove(o, do_unlink=True)


def _fcs(act):
    try:
        return list(act.fcurves), act.fcurves
    except AttributeError:
        cb = act.layers[0].strips[0].channelbag(act.slots[0]); return list(cb.fcurves), cb.fcurves


HESMI_STRIKES = {}
for role, (hand, mode, wa, wb, N) in HESMI_RETIME.items():
    act = actions.get(role)
    if act is None:
        continue
    f_lo, f_hi = (int(x) for x in act.frame_range)
    tgt.animation_data.action = act
    s_ = f_lo + wa * (f_hi - f_lo); e_ = f_lo + wb * (f_hi - f_lo)
    if hand:
        # strike = the punching / slamming hand's contact: the first frame after its speed peak where the speed has
        # fallen below half the peak (the fist stops on the target / the ground)
        def _path(bn):
            out_ = []
            for f in range(f_lo, f_hi + 1):
                bpy.context.scene.frame_set(f)
                out_.append(tgt.matrix_world @ tgt.pose.bones[bn].head)
            return out_
        if hand == "Foot":     # the stamping foot = the one that lifts highest
            cand = [_path("mixamorig:%sFoot" % sd) for sd in ("Left", "Right")]
            pos = max(cand, key=lambda q: max(v.z for v in q) - min(v.z for v in q))
        else:
            pos = _path("mixamorig:%sHand" % hand)
        sp = [0.0] + [(pos[i] - pos[i - 1]).length for i in range(1, len(pos))]
        lo_i, hi_i = int(s_ - f_lo), int(e_ - f_lo)
        pk = max(range(lo_i, hi_i + 1), key=lambda i: sp[i])
        if mode == "reach":
            hp_ = _path("mixamorig:Hips")
            fw_ = [-(pos[i] - hp_[i]).y for i in range(len(pos))]     # rest facing = -Y
            k = max(range(lo_i, hi_i + 1), key=lambda i: fw_[i])
            pk = max(range(lo_i, k + 1), key=lambda i: sp[i])
        elif mode == "down":
            zs_ = [pos[i].z for i in range(len(pos))]
            top = max(range(lo_i, hi_i + 1), key=lambda i: zs_[i])
            zmin = min(zs_[top:hi_i + 1])
            k = next(i for i in range(top, hi_i + 1) if zs_[i] <= zmin + 0.02)
            pk = max(range(lo_i, k + 1), key=lambda i: sp[i])
        else:
            k = next((i for i in range(pk, hi_i + 1) if sp[i] < 0.5 * sp[pk]), pk)
        # start of the move: back from the speed peak to the last near-still frame (cuts the source's idle lead-in)
        st = next((i for i in range(pk, lo_i - 1, -1) if sp[i] < 0.08 * sp[pk]), lo_i)
        s_ = f_lo + max(lo_i, st - 3)
        k_ = f_lo + k
        # the clip's 0.4 point must be the strike: the window end is cut so the post-strike part is 1.5x the pre-strike
        e_ = min(e_, k_ + 1.5 * (k_ - s_))
        src = [s_, k_, e_]; dst = [0.0, 0.4 * N, N]
    else:
        k_ = None; src = [s_, e_]; dst = [0.0, N]

    def remap(x):
        for i in range(len(src) - 1):
            if src[i] <= x <= src[i + 1]:
                return f_lo + dst[i] + (x - src[i]) / max(1e-6, src[i + 1] - src[i]) * (dst[i + 1] - dst[i])
        return None
    fcs, coll = _fcs(act)
    for fc in fcs:
        kp = fc.keyframe_points
        for i in reversed(range(len(kp))):
            if not (s_ - 1e-6 <= kp[i].co[0] <= e_ + 1e-6):
                kp.remove(kp[i])
        for q in kp:
            x0 = q.co[0]; x1 = remap(x0); d = x1 - x0
            q.co[0] = x1; q.handle_left[0] += d; q.handle_right[0] += d
        fc.update()
    HESMI_STRIKES[role] = {"src_frames": [f_lo, f_hi], "window": [round(s_, 1), round(e_, 1)],
                           "strike_src_frame": k_, "out_frames": N + 1, "strike_u": 0.4 if hand else None,
                           "windup_speed_x": round((k_ - s_) / (0.4 * N), 2) if hand else round((e_ - s_) / N, 2)}
    log("hesmi retime", role, json.dumps(HESMI_STRIKES[role]))
if HESMI:
    json.dump(HESMI_STRIKES, open(os.path.join(OUT, "hesmi_retime.json"), "w"), indent=1)
tgt.animation_data.action = None
for pb in tgt.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
bpy.context.view_layer.update()
if V3:
    V3W.thrusts(tgt, actions, SEG, log)
    V3W.lock_arms(tgt, actions, log)
    for pb in tgt.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()

# ---------------------------------------------------------------- run stride: fit the move speed, then plant the feet
# Measured (stride_check.html, the game's own stride.ts): the Meshy run covered 6.3 m/s and the Mixamo run 4.8 m/s of
# ground per cycle while every fighter moves at 3.35 m/s, so the game either rejected the clip's speed and slid the
# feet 27-34 cm a step, or would slow the legs to ~0.7x (slow motion). Fix in the clip: (1) shrink the leg swing about
# its mean pose until the clip's own planted-foot speed is ~RUN_TARGET (cadence kept), (2) lock each stance foot to a
# constant backward speed with an analytic two-bone leg IK so a planted foot does not slide on the ground.
RUN_TARGET = float(os.environ.get("RUN_TARGET", "3.45"))   # a hair over moveSpeed 3.35: plays at ~0.97x
LEG = {sd: ("mixamorig:%sUpLeg" % sd, "mixamorig:%sLeg" % sd, "mixamorig:%sFoot" % sd) for sd in ("Left", "Right")}
STANCE_BAND = 0.03
LEGMODE = os.environ.get("LEGMODE", "A")    # B: soft first pin, legs + hips left out of the loop low-pass, no re-pin
PIN_SOFT0 = int(os.environ.get("PIN_SOFT0", "2")) if (V3 and LEGMODE == "B") else 0
PIN_BAND = float(os.environ.get("PIN_BAND", "0.09"))   # pin x/y a little past the 3 cm band: sub-frame touchdowns slid 1.7-2.9 m/s
# height-eased pin (2026-12-16, measured: Dunsom run slide 2.1/3.1 -> 1.8/2.6 cm, Lisvel 2.9/0.8 -> 2.4/0.9 cm, run jerk rms
# down on both); default ON for the v3x fighters only, so Ardit's pipeline is unchanged
PIN_EASE_H = os.environ.get("PIN_EASE_H", "1" if SRC in ("lisvel_v3", "dunsom_v3", "dunsom_v4b", "dunsom_v4a", "lisvel_v5a") + ("burdam_v5a", "ervet_v5a", "hesmi_v5a") else "0") == "1"


def _fcurves(act):
    try:
        return list(act.fcurves)
    except AttributeError:
        return list(act.layers[0].strips[0].channelbag(act.slots[0]).fcurves)


def _use(act):
    ad = tgt.animation_data or tgt.animation_data_create()
    ad.action = act
    try:
        ad.action_slot = act.slots[0]
    except Exception:
        pass


def _ankles(act):
    """per frame, world ankle (foot head) per side"""
    _use(act)
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    out = {sd: [] for sd in LEG}
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        for sd, (_, _, ft) in LEG.items():
            out[sd].append(tgt.matrix_world @ tgt.pose.bones[ft].head)
    return f0, f1, out


def _planted_speed(act):
    """mean backward (+Y, Blender forward is -Y) speed of each foot while within 3 cm of its lowest point"""
    fps = bpy.context.scene.render.fps
    f0, f1, tr = _ankles(act)
    vs = []
    for sd, P in tr.items():
        zmin = min(p.z for p in P)
        for i in range(len(P) - 1):
            if P[i].z <= zmin + STANCE_BAND and P[i + 1].z <= zmin + STANCE_BAND:
                vs.append((P[i + 1].y - P[i].y) * fps)
    return (sum(vs) / len(vs)) if vs else None


def _scale_legs(act, k, base):
    """leg rotation channels = mean + k * (original - mean)"""
    for fc in _fcurves(act):
        if '"' not in fc.data_path:
            continue
        bn = fc.data_path.split('"')[1]
        if not any(bn in v for v in LEG.values()) or "rotation_quaternion" not in fc.data_path:
            continue
        vals = base[(fc.data_path, fc.array_index)]
        mean = sum(vals) / len(vals)
        for kp, v in zip(fc.keyframe_points, vals):
            kp.co[1] = mean + k * (v - mean); kp.handle_left[1] = kp.co[1]; kp.handle_right[1] = kp.co[1]
        fc.update()


def _foot_lock(act, ref, soft=0):
    """cyclic: the last key equals the first (loop closed), so the cycle has n-1 unique frames; each stance run is
    pinned to its mid-stance point moving backward at `ref`, solved per frame with a two-bone leg IK"""
    fps = bpy.context.scene.render.fps
    f0, f1, tr = _ankles(act)
    n = f1 - f0      # unique frames (frame f1 == frame f0)
    targets = {}
    for sd, P in tr.items():
        P = P[:n]
        zmin = min(p.z for p in P)
        st = [P[i].z <= zmin + PIN_BAND for i in range(n)]
        T = [None] * n
        if all(st):
            targets[sd] = T; continue
        start = next(i for i in range(n) if not st[i])       # begin scanning at a swing frame
        i = 0
        while i < n:
            idx0 = (start + i) % n
            if st[idx0]:
                run = []
                while i < n and st[(start + i) % n]:
                    run.append((start + i) % n); i += 1
                mloc = len(run) // 2; m = run[mloc]
                for kk, idx in enumerate(run):
                    T[idx] = Vector((P[m].x, P[m].y + ref * (kk - mloc) / fps, min(P[idx].z, zmin + 0.004) if P[idx].z <= zmin + STANCE_BAND else P[idx].z))
                    if PIN_EASE_H:   # 2026-12-16 (v3x): ease by HEIGHT, not by frame: full pin inside the game's 3 cm stance
                        # band (+5 mm), blended to the clip's own path between there and PIN_BAND. A frame-count ease left
                        # the touchdown frame half-pinned inside the band (Dunsom run: 1.8 m/s at 2.4 cm = 3.1 cm slide)
                        h = P[idx].z - zmin; lo = STANCE_BAND + 0.005
                        w = 1.0 if h <= lo else max(0.0, 1.0 - (h - lo) / max(1e-4, PIN_BAND - lo))
                        w = w * w * (3 - 2 * w)
                        T[idx] = P[idx].lerp(T[idx], w)
                    elif soft:     # ease into / out of the pin over `soft` frames (a hard pin is a velocity step = jerk)
                        w = min(1.0, (kk + 1) / (soft + 1), (len(run) - kk) / (soft + 1))
                        w = w * w * (3 - 2 * w)
                        T[idx] = P[idx].lerp(T[idx], w)
            else:
                i += 1
        targets[sd] = T
    _use(act)
    for fi in range(n + 1):
        f = f0 + fi
        src = fi % n
        bpy.context.scene.frame_set(f0 + src if fi == n else f)
        for sd, (th, sh, ft) in LEG.items():
            T = targets[sd]
            if T[src] is None:
                continue
            pt, ps, pf = (tgt.pose.bones[b] for b in (th, sh, ft))
            if fi == n:     # copy the solved first frame onto the closing frame
                for b in (pt, ps, pf):
                    b.keyframe_insert("rotation_quaternion", frame=f, group=b.name)
                continue
            awi = tgt.matrix_world.inverted()
            H = pt.head.copy(); K = ps.head.copy(); A = pf.head.copy()
            goal = awi @ T[src]
            foot_rot = pf.matrix.to_3x3().copy()
            L1 = (K - H).length; L2 = (A - K).length
            dv = goal - H; d = min(dv.length, (L1 + L2) * 0.999); dirv = dv.normalized()
            a = (L1 * L1 - L2 * L2 + d * d) / (2 * d); h = math.sqrt(max(0.0, L1 * L1 - a * a))
            bend = (K - H) - dirv * (K - H).dot(dirv)
            bend = bend.normalized() if bend.length > 1e-6 else Vector((0, -1, 0))
            K2 = H + dirv * a + bend * h
            R1 = (K - H).normalized().rotation_difference((K2 - H).normalized()).to_matrix().to_4x4()
            pt.matrix = Matrix.Translation(H) @ R1 @ Matrix.Translation(-H) @ pt.matrix
            bpy.context.view_layer.update()
            K = ps.head.copy(); A = pf.head.copy()
            R2 = (A - K).normalized().rotation_difference((goal - K).normalized()).to_matrix().to_4x4()
            ps.matrix = Matrix.Translation(K) @ R2 @ Matrix.Translation(-K) @ ps.matrix
            bpy.context.view_layer.update()
            M = foot_rot.to_4x4(); M.translation = pf.head.copy()
            pf.matrix = M
            bpy.context.view_layer.update()
            for b in (pt, ps, pf):
                b.keyframe_insert("rotation_quaternion", frame=f, group=b.name)


def _quat_continuity(role, act):
    """quaternion keys must be sign-continuous whenever curves are evaluated BETWEEN keys (q and -q are the same pose,
    but a curve from q to -q passes through zero: single-frame spikes of up to 1.6 m at the spear tip). Keys written
    from a matrix (IK, guards) come back with an arbitrary sign, so this runs after every such pass."""
    qg = {}
    for fc in _fcurves(act):
        if fc.data_path.endswith("rotation_quaternion"):
            qg.setdefault(fc.data_path, [None] * 4)[fc.array_index] = fc
    flips = 0
    for dp, fcs in qg.items():
        if None in fcs:
            continue
        times = sorted({round(kp.co[0], 4) for fc in fcs for kp in fc.keyframe_points})
        keys = {c: {round(kp.co[0], 4): kp for kp in fcs[c].keyframe_points} for c in range(4)}
        prev = None
        for t in times:
            q = [keys[c][t].co[1] if t in keys[c] else fcs[c].evaluate(t) for c in range(4)]
            if prev is not None and sum(x * y for x, y in zip(q, prev)) < 0:
                q = [-x for x in q]; flips += 1
                for c in range(4):
                    if t in keys[c]:
                        keys[c][t].co[1] = q[c]
            prev = q
        for fc in fcs:
            fc.update()
    if flips:
        log("curves %s: %d quaternion keys flipped to the continuous hemisphere" % (role, flips))
    return flips


def _despike(role, act, lim=25.0):
    """safety net after every keying pass: per pose bone, an integer frame whose rotation is > lim deg away from the
    midpoint of its two neighbours while the neighbours are within 40 deg of each other is a one-frame flip (IK
    branch or guard sign); key it to the neighbours' midpoint. Logs every fix so the source can be traced."""
    _use(act)
    f0, f1 = int(round(act.frame_range[0])), int(round(act.frame_range[1]))
    Q = {}
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        for pb in tgt.pose.bones:
            Q.setdefault(pb.name, []).append(pb.rotation_quaternion.copy())
    fixes = []
    for n, qs in Q.items():
        for i in range(1, len(qs) - 1):
            mid = qs[i - 1].slerp(qs[i + 1], 0.5)
            if math.degrees(qs[i].rotation_difference(mid).angle) > lim and \
               math.degrees(qs[i - 1].rotation_difference(qs[i + 1]).angle) < 40:
                pb = tgt.pose.bones[n]
                bpy.context.scene.frame_set(f0 + i)
                pb.rotation_quaternion = mid if mid.dot(qs[i - 1]) >= 0 else -mid
                pb.keyframe_insert("rotation_quaternion", frame=f0 + i, group=n)
                qs[i] = mid
                fixes.append((n.replace("mixamorig:", ""), i))
    if fixes:
        log("despike %s:" % role, fixes)
    return fixes


def _damp(act, role, hips_k=float(os.environ.get("HIPS_K", "0.4")), torso_k=float(os.environ.get("TORSO_K", "0.4"))):
    """smoothness (owner 2026-12-16, measured in three.js against the old Ardit): the Mixamo run bounced the hips
    11.4 cm (old model 4.1) and twisted the torso so hard that the held spear tip jerked 5x more. Hips height is
    compressed toward its LOWEST point (stance stays reachable for the foot lock that follows), the spine / neck
    rotations toward their clip mean."""
    _use(act)
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    frames = list(range(f0, f1 + 1))
    torso = [n for n in ("mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2", "mixamorig:Neck") if n in tgt.pose.bones]
    Qs = {n: [] for n in torso}; Z = []
    hp = tgt.pose.bones["mixamorig:Hips"]
    for f in frames:
        bpy.context.scene.frame_set(f)
        for n in torso:
            Qs[n].append(tgt.pose.bones[n].rotation_quaternion.copy())
        Z.append((tgt.matrix_world @ hp.head).z)
    zmin = min(Z)
    inv = tgt.matrix_world.inverted().to_3x3()
    locs = []
    for f, z in zip(frames, Z):
        bpy.context.scene.frame_set(f)
        M = hp.matrix.copy(); M.translation = M.translation + inv @ Vector((0, 0, (zmin + hips_k * (z - zmin)) - z))
        hp.matrix = M; locs.append(hp.location.copy())
    for n in torso:
        q0 = Qs[n][0]; acc = Vector((0, 0, 0, 0))
        for q in Qs[n]:
            acc += Vector(q) if q.dot(q0) >= 0 else -Vector(q)
        mean = Quaternion(acc).normalized()
        pb = tgt.pose.bones[n]
        for f, q in zip(frames, Qs[n]):
            pb.rotation_quaternion = mean.slerp(q, torso_k)
            pb.keyframe_insert("rotation_quaternion", frame=f, group=n)
    for f, lo in zip(frames, locs):
        hp.location = lo
        hp.keyframe_insert("location", frame=f, group=hp.name)
    bpy.context.view_layer.update()
    log("smooth %s: hips bounce %.1f -> %.1f cm, torso rotation x%.2f about its mean" % (role, (max(Z) - zmin) * 100, hips_k * (max(Z) - zmin) * 100, torso_k))


if "run" in actions:
    ra = actions["run"]
    base = {}
    for fc in _fcurves(ra):
        base[(fc.data_path, fc.array_index)] = [kp.co[1] for kp in fc.keyframe_points]
    v0 = _planted_speed(ra)
    best = (abs(v0 - RUN_TARGET), 1.0, v0)
    for k in (0.9, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5):
        _scale_legs(ra, k, base)
        v = _planted_speed(ra)
        if v is not None and abs(v - RUN_TARGET) < best[0]:
            best = (abs(v - RUN_TARGET), k, v)
    _, kbest, vbest = best
    _scale_legs(ra, kbest, base)
    log("run stride: clip planted speed %.2f m/s -> leg swing x%.2f -> %.2f m/s (target %.2f)" % (v0, kbest, vbest, RUN_TARGET))
    if V3:
        _damp(ra, "run")
    _foot_lock(ra, vbest, soft=PIN_SOFT0)
    log("run stride: planted speed after foot lock %.2f m/s" % _planted_speed(ra))
    # 2026-12-16 idle->run (Ardit): the game cuts into the run at phase 0 with a 0.1 s crossfade; the run's hips lean /
    # twist sat ~25 deg off the idle, so the whole upper body (and the 2.3 m spear) swung 63 cm in 0.1 s (tip jerk 2.3x the
    # old model's). Counter-rotate the Spine by RUN_UPPER_MATCH of the mean hips delta (measured: x0.6 -> tip jerk 4,605 rms, x1.0 -> 3,058; old 3,146): the legs keep the run's lean,
    # the chest (and what it carries) stays nearer the idle's orientation. 0 = off (default for every other source).
    _rum = float(os.environ.get("RUN_UPPER_MATCH", {"ardit_v3": "1.0", "ardit_v5a": "1.0"}.get(SRC, "0")))
    if _rum > 0 and "idle" in actions and "mixamorig:Spine" in tgt.pose.bones:
        def _mean_hips(act):
            _use(act); f0_, f1_ = int(act.frame_range[0]), int(act.frame_range[1]); acc = Vector((0, 0, 0, 0)); q0 = None
            for f in range(f0_, f1_ + 1):
                bpy.context.scene.frame_set(f)
                q = (tgt.matrix_world.to_quaternion() @ tgt.pose.bones["mixamorig:Hips"].matrix.to_quaternion())
                q0 = q0 or q; acc += Vector(q) if q.dot(q0) >= 0 else -Vector(q)
            return Quaternion(acc).normalized()
        qi, qr = _mean_hips(actions["idle"]), _mean_hips(ra)
        dq = qi @ qr.inverted()                     # world rotation taking the run's mean hips onto the idle's
        ax, ang = dq.to_axis_angle()
        Rw = Quaternion(ax, ang * _rum).to_matrix()
        aw3 = tgt.matrix_world.to_3x3().normalized(); Ra = aw3.inverted() @ Rw @ aw3
        _use(ra); sp = tgt.pose.bones["mixamorig:Spine"]
        f0_, f1_ = int(ra.frame_range[0]), int(ra.frame_range[1]); qs = []
        for f in range(f0_, f1_ + 1):
            bpy.context.scene.frame_set(f)
            hd = sp.head.copy()
            sp.matrix = Matrix.Translation(hd) @ Ra.to_4x4() @ Matrix.Translation(-hd) @ sp.matrix
            qs.append(sp.rotation_quaternion.copy())
        for f, q in zip(range(f0_, f1_ + 1), qs):
            sp.rotation_quaternion = q; sp.keyframe_insert("rotation_quaternion", frame=f, group=sp.name)
        bpy.context.view_layer.update()
        log("run upper body: hips mean %.1f deg off the idle; spine counter-rotated x%.2f" % (math.degrees(ang), _rum))
    RUN_FIT = {"clip_planted_speed_before": round(v0, 3), "leg_swing_scale": kbest, "planted_speed_after_scale": round(vbest, 3)}
else:
    RUN_FIT = None
WALK_FIT = None
if V3 and "walk" in actions:
    wa = actions["walk"]
    vw = _planted_speed(wa)
    if vw is not None:
        _damp(wa, "walk")
        _foot_lock(wa, vw, soft=PIN_SOFT0)
        WALK_FIT = {"planted_speed": round(vw, 3), "after_lock": round(_planted_speed(wa) or 0, 3)}
    log("walk stride:", WALK_FIT)


# ---------------------------------------------------------------- v3: shield carry clearance + weapons in the death fall
V3CARRY = None
if V3:
    for _deg in (0, -3, -6, -9, -12, -15):
        V3W.lock_arms(tgt, actions, log, carry=V3W.carry_quat(tgt, _deg))
        _room = V3W.shield_room(tgt, body, actions, SEG)
        log("v3 shield carry abduction %+d deg -> lowest body-to-shield signed distance %.1f cm" % (_deg, _room * 100))
        V3CARRY = {"abduction_deg": _deg, "room_cm": round(_room * 100, 1)}
        if _room >= 0.015:
            break
    # 2026-12-16 side-view check: keep the pavise upright in the run/walk (the torso lean tipped it into a flat ramp)
    V3UPRIGHT = V3W.upright_shield(tgt, actions, log)
    for pb in tgt.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()


# ---------------------------------------------------------------- ground contact (owner: "they float over the game")
# Measured on the skinned mesh in three.js (model_audit.html): the retargeted Mixamo clips left the soles 8-24 cm over
# the ground in attack1, 11 cm in cast_a1, 31 cm in stunned, 44 cm at the end of death, while the old models sit at
# 0 +-0.5 cm in every clip. Cause: hips height is copied as a delta from the Mixamo performer, whose legs differ.
# Fix: shift the hips vertically so the lowest body vertex is on the ground plane. Clips that contain a flight phase
# (run / walk / dash / victory / leap) get ONE offset for the whole clip (their lowest frame lands on 0); every other
# clip is grounded per frame.
import numpy as np
GROUND_WHOLE = {"run", "walk", "dash", "victory", "domefall_leap"}
if V3X:     # v3x clips with authored airborne legs (Lisvel's backstep) keep their hop: one offset per clip
    GROUND_WHOLE |= set(getattr(V3W, "GROUND_WHOLE", ()))
HIPS = "mixamorig:Hips"


def _body_min_z(dg):
    ob = body.evaluated_get(dg)
    me = ob.to_mesh()
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    ob.to_mesh_clear()
    co = co.reshape(-1, 3)
    if V3:   # the spear butt / shield never define the ground: the soles do
        co = co[~(SEG["spear"] | SEG["shield"])]
    mw = np.array(body.matrix_world)
    z = co @ mw[2, :3] + mw[2, 3]
    return float(z.min())


def _ground(role, act):
    _use(act)
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    dg = bpy.context.evaluated_depsgraph_get()
    mins = []
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        mins.append(_body_min_z(dg))
    whole = role in GROUND_WHOLE
    pb = tgt.pose.bones[HIPS]
    inv = tgt.matrix_world.inverted().to_3x3()
    # solve every frame first, then key every frame: keying only the frames that moved (as before 2026-12-16) let
    # the un-keyed frames interpolate between shifted neighbours, and keys inserted early changed what later frames
    # evaluated to (measured: Ardit v3 cast_a3 body 75 cm under the floor)
    locs = []
    for i, f in enumerate(range(f0, f1 + 1)):
        dz = -(min(mins) if whole else mins[i])
        bpy.context.scene.frame_set(f)
        M = pb.matrix.copy()
        M.translation = M.translation + inv @ Vector((0, 0, dz))
        pb.matrix = M
        locs.append(pb.location.copy())
    for f, lo in zip(range(f0, f1 + 1), locs):
        pb.location = lo
        pb.keyframe_insert("location", frame=f, group=pb.name)
    bpy.context.view_layer.update()
    return round(min(mins) * 100, 1), round(max(mins) * 100, 1)


GROUND_FIX = {}
for role, act in actions.items():
    GROUND_FIX[role] = _ground(role, act)
log("ground contact before fix (lowest vertex min/max cm per clip):", GROUND_FIX)
if V3:
    V3DEATH = {}
    for _pass in range(3):      # the arm swing can change the lowest BODY point: re-ground, then check once more
        _g = V3W.floor_guard(tgt, body, actions, SEG, log)
        for _r in _g:
            _ground(_r, actions[_r]); V3DEATH.setdefault(_r, []).append(_g[_r])
# ---------------------------------------------------------------- smooth curves, 30 fps keys (owner 2026-12-16)
    # The source clips are 24 fps LINEAR keys: angular velocity is a staircase that changes 24x a second, which the game's
    # 50-60 Hz sampling shows as a jerky run. Every key becomes an auto-clamped Bezier (C1 curves through the same poses,
    # no overshoot; loops cyclic so the seam has no kink) and the exporter samples them at 30 fps (the old models' rate).
    FPS_OUT = int(os.environ.get("FPS_OUT", "30"))
    if V3 and FPS_OUT != bpy.context.scene.render.fps:
        _k = FPS_OUT / bpy.context.scene.render.fps
        LOOPS = {"idle", "idle_lobby", "run", "walk"}
        for role, act in actions.items():
            _quat_continuity(role, act)
            f0 = act.frame_range[0]
            try:
                act.use_frame_range = False
            except Exception:
                pass
            for fc in _fcurves(act):
                kps = fc.keyframe_points
                for i in reversed(range(len(kps))):
                    kp = kps[i]
                    kp.co.x = f0 + (kp.co.x - f0) * _k
                    kp.interpolation = "BEZIER"; kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
                if role in LOOPS and not any(m.type == "CYCLES" for m in fc.modifiers):
                    fc.modifiers.new("CYCLES")
                fc.update()
        bpy.context.scene.render.fps = FPS_OUT
        log("curves: Bezier, resampled to %d fps" % FPS_OUT)
        # the run / walk leg chain is keyed per source frame by the foot-lock IK: tiny frame-to-frame IK differences
        # are what made our shins jerk 1.8x the old model's. Bake each loop at the new rate and low-pass it cyclically.
        LOOP_SIGMA = float(os.environ.get("LOOP_SIGMA", "1.5"))
        import numpy as _np
        for role in ("run", "walk"):
            act = actions.get(role)
            if act is None or LOOP_SIGMA <= 0:
                continue
            f0, f1 = int(round(act.frame_range[0])), int(round(act.frame_range[1]))
            N = f1 - f0
            _sg = float(os.environ.get("LOOP_SIGMA_" + role.upper(), 2.0 if role == "run" else LOOP_SIGMA))
            k = _np.exp(-0.5 * (_np.arange(-3, 4) / _sg) ** 2); k /= k.sum()
            for fc in _fcurves(act):
                if not fc.data_path.startswith("pose.bones"):
                    continue
                if LEGMODE == "B" and any(('"%s"' % b) in fc.data_path for b in sum(LEG.values(), ()) + ("mixamorig:Hips", "mixamorig:LeftToeBase", "mixamorig:RightToeBase")):
                    continue
                v = _np.array([fc.evaluate(f0 + i) for i in range(N)])
                vs = sum(k[j] * _np.roll(v, 3 - j) for j in range(7))
                for m in list(fc.modifiers):
                    fc.modifiers.remove(m)
                fc.keyframe_points.clear()
                fc.keyframe_points.add(N + 1)
                for i in range(N + 1):
                    kp = fc.keyframe_points[i]; kp.co = (f0 + i, vs[i % N]); kp.interpolation = "LINEAR"
                fc.modifiers.new("CYCLES"); fc.update()
            # quaternion components were filtered separately: renormalise per bone and frame
            _use(act)
            groups = {}
            for fc in _fcurves(act):
                if fc.data_path.endswith("rotation_quaternion"):
                    groups.setdefault(fc.data_path, [None] * 4)[fc.array_index] = fc
            for dp, fcs in groups.items():
                if None in fcs or any(len(fc_.keyframe_points) != N + 1 for fc_ in fcs):
                    continue
                for i in range(N + 1):
                    q = _np.array([fcs[c].keyframe_points[i].co[1] for c in range(4)]); q /= _np.linalg.norm(q)
                    for c in range(4):
                        fcs[c].keyframe_points[i].co[1] = q[c]
                for c in range(4):
                    fcs[c].update()
            log("smooth %s: baked at %d fps and low-passed (gaussian sigma %.1f frames, cyclic)" % (role, FPS_OUT, LOOP_SIGMA))
            # the low-pass softened the planted feet: pin them again (stance frames only, now at the 30 fps rate)
            _lock_v = (RUN_FIT or {}).get("planted_speed_after_scale") if role == "run" else (WALK_FIT or {}).get("planted_speed")
            if _lock_v and LEGMODE != "B":
                # measured 2026-12-16 (smooth_probe + stride_check sweeps): run sigma 2.0 + eased re-pin 1 frame -> joint
                # jerk 4492 rms vs old 5796, slide 1.3/0.8 cm; walk sigma 1.5 needs no re-pin (slide 0.8/1.0 cm)
                _soft = int(os.environ.get("PIN_SOFT_" + role.upper(), "1" if role == "run" else "-1"))
                if _soft >= 0:
                    _foot_lock(act, _lock_v, soft=_soft)
                log("smooth %s: feet re-pinned after the low-pass at %.2f m/s" % (role, _lock_v))
        # the curves now pass between the old keys: put the weapons and the soles back on the floor at the new rate
        if V3 and (not V3X or SRC in ("burdam_v5a", "ervet_v5a", "hesmi_v5a")) and getattr(V3W, "PROPMAT", False):
            V3W.retime(tgt, body, actions, SEG, log)   # v5a: strikes on 0.4 of the clip; the guards below clean the warp
        V3W.body_guard(tgt, body, actions, SEG, log)
        for _pass in range(2):
            _g = V3W.floor_guard(tgt, body, actions, SEG, log)
            for role, act in actions.items():
                _quat_continuity(role, act)
                GROUND_FIX[role] = _ground(role, act)
        for _pass in range(4):      # final passes: weapons, then the body back on the floor, until the guard is quiet
            _g = V3W.floor_guard(tgt, body, actions, SEG, log)
            _b = V3W.body_guard(tgt, body, {r: a for r, a in actions.items() if r in _g}, SEG, log) if _g else {}
            for role, act in actions.items():
                _quat_continuity(role, act)
                _despike(role, act)
                _quat_continuity(role, act)
                GROUND_FIX[role] = _ground(role, act)
            if not _g:
                break
        if V3 and (not V3X or SRC in ("burdam_v5a", "ervet_v5a", "hesmi_v5a")) and getattr(V3W, "PROPMAT", False):
            # v5a second strike retime: the guards above shift the strikes a little; then one guard pass on the clips
            # it moved (the warp creates in-between poses the guards have not seen)
            _rt = V3W.retime(tgt, body, actions, SEG, log)
            _mv = {r: actions[r] for r, v in _rt.items() if "strike_frame_after" in v}
            if _mv:
                V3W.body_guard(tgt, body, _mv, SEG, log)
                for role in _mv:
                    _quat_continuity(role, actions[role]); GROUND_FIX[role] = _ground(role, actions[role])
                # the guard's swing can move a strike again (ult +58 ms measured): last retime, no guard after it -
                # measure() below reports any contact it leaves
                V3W.retime(tgt, body, {r: actions[r] for r in _mv}, SEG, log)
if HESMI:
    # Hesmi (no weapon method): the same owner 2026-12-16 curve standard as the v3x fighters - auto-clamped Bezier
    # through every key, sampled at 30 fps; the run loop baked at 30 fps, gaussian low-passed (sigma 2.0, cyclic),
    # feet re-pinned; then every clip back on the floor
    FPS_OUT = int(os.environ.get("FPS_OUT", "30"))
    if FPS_OUT != bpy.context.scene.render.fps:
        _k = FPS_OUT / bpy.context.scene.render.fps
        for role, act in actions.items():
            _quat_continuity(role, act)
            f0 = act.frame_range[0]
            try:
                act.use_frame_range = False
            except Exception:
                pass
            for fc in _fcurves(act):
                for kp in fc.keyframe_points:
                    kp.co.x = f0 + (kp.co.x - f0) * _k
                    kp.handle_left.x = f0 + (kp.handle_left.x - f0) * _k; kp.handle_right.x = f0 + (kp.handle_right.x - f0) * _k
                    kp.interpolation = "BEZIER"; kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
                if role in ("idle", "idle_lobby", "run") and not any(m.type == "CYCLES" for m in fc.modifiers):
                    fc.modifiers.new("CYCLES")
                fc.update()
        bpy.context.scene.render.fps = FPS_OUT
        log("hesmi curves: Bezier, resampled to %d fps" % FPS_OUT)
        import numpy as _np
        act = actions["run"]
        f0, f1 = int(round(act.frame_range[0])), int(round(act.frame_range[1])); N = f1 - f0
        k = _np.exp(-0.5 * (_np.arange(-3, 4) / 2.0) ** 2); k /= k.sum()
        for fc in _fcurves(act):
            if not fc.data_path.startswith("pose.bones"):
                continue
            v = _np.array([fc.evaluate(f0 + i) for i in range(N)])
            vs = sum(k[j] * _np.roll(v, 3 - j) for j in range(7))
            for m in list(fc.modifiers):
                fc.modifiers.remove(m)
            fc.keyframe_points.clear(); fc.keyframe_points.add(N + 1)
            for i in range(N + 1):
                kp = fc.keyframe_points[i]; kp.co = (f0 + i, vs[i % N]); kp.interpolation = "LINEAR"
            fc.modifiers.new("CYCLES"); fc.update()
        _use(act)
        groups = {}
        for fc in _fcurves(act):
            if fc.data_path.endswith("rotation_quaternion"):
                groups.setdefault(fc.data_path, [None] * 4)[fc.array_index] = fc
        for dp, fcs in groups.items():
            if None in fcs or any(len(fc_.keyframe_points) != N + 1 for fc_ in fcs):
                continue
            for i in range(N + 1):
                q = _np.array([fcs[c].keyframe_points[i].co[1] for c in range(4)]); q /= _np.linalg.norm(q)
                for c in range(4):
                    fcs[c].keyframe_points[i].co[1] = q[c]
            for c in range(4):
                fcs[c].update()
        _lv = (RUN_FIT or {}).get("planted_speed_after_scale")
        if _lv:
            _foot_lock(act, _lv, soft=1)
        log("hesmi run: baked at %d fps, low-passed sigma 2.0, feet re-pinned at %s m/s" % (FPS_OUT, _lv))
        # second, fine strike retime on the 30 fps curves: the Bezier pass moves the measured strike by up to 1.4
        # frames (cast_a2 +18 ms on a 0.1 s cast where one frame is 13 ms, build 5); re-find it with the same rule
        # the timing check uses (tools/bl_hesmi_timing.py) and warp it back onto 0.4
        def _strike(role, hand, mode, act):
            _use(act)
            f_lo, f_hi = (int(round(x)) for x in act.frame_range); n_ = f_hi - f_lo
            def _pp(bn):
                o_ = []
                for f in range(f_lo, f_hi + 1):
                    bpy.context.scene.frame_set(f); o_.append(tgt.matrix_world @ tgt.pose.bones[bn].head)
                return o_
            if hand == "Foot":
                c_ = [_pp("mixamorig:LeftFoot"), _pp("mixamorig:RightFoot")]
                pos = max(c_, key=lambda q: max(v.z for v in q) - min(v.z for v in q))
            else:
                pos = _pp("mixamorig:%sHand" % hand)
            hp_ = _pp("mixamorig:Hips")
            sp = [0.0] + [(pos[i] - pos[i - 1]).length for i in range(1, n_ + 1)]
            win = range(0, int(0.75 * n_) + 1)
            if mode == "reach":
                k = max(win, key=lambda i: -(pos[i] - hp_[i]).y)
            elif mode == "down":
                top = max(win, key=lambda i: pos[i].z); zmin = min(pos[i].z for i in range(top, int(0.75 * n_) + 1))
                k = next(i for i in range(top, n_ + 1) if pos[i].z <= zmin + 0.02)
            else:
                pk = max(win, key=lambda i: sp[i]); k = next((i for i in range(pk, n_ + 1) if sp[i] < 0.5 * sp[pk]), pk)
            return k, f_lo, f_hi, n_
        for role, (hand, mode, wa, wb, N_) in HESMI_RETIME.items():
            act = actions[role]; hist = []
            for _it in range(4):      # measure on the grounded clip -> warp -> re-ground, until the strike sits on 0.4
                _quat_continuity(role, act); GROUND_FIX[role] = _ground(role, act)
                k, f_lo, f_hi, n_ = _strike(role, hand, mode, act)
                want = 0.4 * n_; hist.append(k)
                if abs(k - want) <= 0.5 or not (0 < k < n_):
                    break
                src = [f_lo, f_lo + k, f_hi]; dst = [f_lo, f_lo + want, f_hi]
                def _rm(x):
                    for i in range(2):
                        if src[i] <= x <= src[i + 1]:
                            return dst[i] + (x - src[i]) / max(1e-6, src[i + 1] - src[i]) * (dst[i + 1] - dst[i])
                    return x
                for fc in _fcurves(act):
                    for q in fc.keyframe_points:
                        x0 = q.co.x; x1 = _rm(x0); d = x1 - x0
                        q.co.x = x1; q.handle_left.x += d; q.handle_right.x += d
                    fc.update()
            HESMI_STRIKES[role]["fine_pass"] = {"strike_frames_per_pass_30fps": hist, "target": round(want, 2)}
            log("hesmi fine retime", role, json.dumps(HESMI_STRIKES[role]["fine_pass"]))
        json.dump(HESMI_STRIKES, open(os.path.join(OUT, "hesmi_retime.json"), "w"), indent=1)
        # fist guard (owner: no limb through the body; brief: clearances >= 3 cm). Measured on build 7
        # (tools/bl_fist_clear.py): the left guard fist 0.34 cm from the hood/chest in attack1, the right fist 1.1 cm
        # in dash and 2.0 cm at the end of recall. Per frame, the fist that is closer than FIST_CLEAR to the head /
        # neck / torso surface is swung away from the nearest torso point by turning the upper arm about the shoulder
        # (angle = missing gap / shoulder-to-fist distance); the per-frame angles are spread over +-3 frames with a
        # max-envelope gaussian so nothing pops, keyed, and re-measured (3 passes).
        FIST_CLEAR = 0.035
        _gn = {g.index: g.name for g in body.vertex_groups}
        _dom = [(_gn.get(max(v.groups, key=lambda g: g.weight).group, "") if v.groups else "") for v in body.data.vertices]
        _FI = {sd: _np.array([("mixamorig:%sHand" % sd) in d for d in _dom]) for sd in ("Left", "Right")}
        _CO = _np.array([d in ("mixamorig:Head", "mixamorig:Neck", "mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2") for d in _dom])
        _COI = _np.nonzero(_CO)[0]
        from mathutils.kdtree import KDTree as _KD
        from mathutils import Quaternion as _Q

        def _mesh_now():
            dg_ = bpy.context.evaluated_depsgraph_get(); ob_ = body.evaluated_get(dg_); me_ = ob_.to_mesh()
            c_ = _np.empty(len(me_.vertices) * 3, _np.float32); me_.vertices.foreach_get("co", c_); ob_.to_mesh_clear()
            c_ = c_.reshape(-1, 3); mw_ = _np.array(body.matrix_world)
            return c_ @ mw_[:3, :3].T + mw_[:3, 3]
        FIST_GUARD = {}
        for role, act in actions.items():
            if role in ("run",):
                continue
            _use(act)
            f_lo, f_hi = (int(round(x)) for x in act.frame_range)
            for _pass in range(10):
                need = {sd: {} for sd in _FI}; need_h = {}
                worst = {sd: 9.0 for sd in _FI}
                for f in range(f_lo, f_hi + 1):
                    bpy.context.scene.frame_set(f); P_ = _mesh_now()
                    kd = _KD(int(_CO.sum()))
                    for i_, c_ in enumerate(P_[_CO]):
                        kd.insert(c_, i_)
                    kd.balance()
                    for sd, m_ in _FI.items():
                        best = (9.0, None, None, None)
                        for c_ in P_[m_]:
                            q_, qi_, d_ = kd.find(c_)
                            if d_ < best[0]:
                                best = (d_, Vector(c_), Vector(q_), _dom[_COI[qi_]])
                        worst[sd] = min(worst[sd], best[0])
                        if best[0] < FIST_CLEAR:
                            sh = tgt.matrix_world @ tgt.pose.bones["mixamorig:%sArm" % sd].head
                            # away from the body's CENTRE LINE (spine -> neck -> head -> 25 cm over the head), not from
                            # the nearest surface point: a fist already in the thin hood has its nearest point on the
                            # wrong side (build 8: the guard pushed the left fist 0.34 -> 0.16 cm, i.e. further in)
                            cl = [tgt.matrix_world @ tgt.pose.bones[b_].head for b_ in ("mixamorig:Spine", "mixamorig:Neck", "mixamorig:Head")]
                            cl.append(cl[-1] + (cl[-1] - cl[-2]).normalized() * 0.25)
                            best_c = None
                            for a0, a1 in zip(cl[:-1], cl[1:]):
                                seg = a1 - a0; t_ = max(0.0, min(1.0, (best[1] - a0).dot(seg) / max(1e-9, seg.length_squared)))
                                c_ = a0 + seg * t_
                                if best_c is None or (best[1] - c_).length < (best[1] - best_c).length:
                                    best_c = c_
                            away = best[1] - best_c; away = away.normalized() if away.length > 1e-6 else Vector((0, -1, 0))
                            lever = best[1] - sh
                            ax = lever.cross(away)
                            # from pass 6 on (the arm alone settles attack1 by pass 5, build 11), a fist still on the HEAD (dash: the roll tucks the head onto the right
                            # gauntlet; turning the arm oscillated 0.5-1.8 cm for 10 passes, build 11) turns the head
                            # away from the fist about the neck instead
                            if _pass >= 6 and best[3] in ("mixamorig:Head", "mixamorig:Neck"):
                                pv = tgt.matrix_world @ tgt.pose.bones["mixamorig:Head"].head
                                lh = best[2] - pv; ah = lh.cross(-away)
                                if ah.length > 1e-6 and lh.length > 0.03:
                                    need_h[f] = max(need_h.get(f, (None, 0.0)), (ah.normalized(), 1.5 * (FIST_CLEAR + 0.01 - best[0]) / lh.length), key=lambda x: x[1])
                            elif ax.length > 1e-6 and lever.length > 0.05:
                                need[sd][f] = (ax.normalized(), 1.5 * (FIST_CLEAR + 0.01 - best[0]) / lever.length)   # 1.5x: build 10 crept up 0.3-0.5 cm a pass
                if need_h:
                    need["Head"] = need_h
                if any(need.values()):
                    log("hesmi fist guard %s pass %d: frames under %.1f cm %s, closest %s" % (role, _pass, FIST_CLEAR * 100,
                        {k_: sorted(v_) for k_, v_ in need.items() if v_}, {k_: round(v_ * 100, 2) for k_, v_ in worst.items()}))
                if not any(need.values()):
                    break
                for sd, fr in need.items():
                    if not fr:
                        continue
                    pb = tgt.pose.bones["mixamorig:Head" if sd == "Head" else "mixamorig:%sArm" % sd]
                    keys = {}
                    for f in range(f_lo, f_hi + 1):
                        wsum = 0.0; ang = 0.0; axs = Vector((0, 0, 0))
                        for g_, (a_, t_) in fr.items():
                            w_ = math.exp(-0.5 * ((f - g_) / 1.5) ** 2) if abs(f - g_) <= 4 else 0.0
                            if w_ * t_ > ang:
                                ang = w_ * t_
                            axs += a_ * w_ * t_
                        if ang > 1e-4 and axs.length > 1e-6:
                            keys[f] = (axs.normalized(), ang)
                    # world rotation about the shoulder -> pose-basis rotation of the upper arm
                    for f, (a_, ang) in keys.items():
                        bpy.context.scene.frame_set(f)
                        Mw = tgt.matrix_world @ pb.matrix
                        R = _Q(a_, ang).to_matrix().to_4x4()
                        loc = Mw.translation.copy()
                        Mn = Matrix.Translation(loc) @ R @ Matrix.Translation(-loc) @ Mw
                        pb.matrix = tgt.matrix_world.inverted() @ Mn
                        pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
                    bpy.context.view_layer.update()
            FIST_GUARD[role] = {sd: round(worst[sd] * 100, 2) for sd in worst}
            log("hesmi fist guard %s: closest fist-to-torso after the guard (cm, last pass measured) %s" % (role, FIST_GUARD[role]))
        for role, act in actions.items():
            _quat_continuity(role, act); _despike(role, act); _quat_continuity(role, act)
            GROUND_FIX[role] = _ground(role, act)
        log("hesmi ground after the curve pass (lowest vertex min/max cm):", GROUND_FIX)
tgt.animation_data.action = None
for pb in tgt.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
bpy.context.view_layer.update()


# ---------------------------------------------------------------- grip measurement (rest pose)
def vg_verts(names, wmin=0.4):
    idx = {g.index for g in body.vertex_groups if g.name in names}
    mw = body.matrix_world
    out = []
    for v in body.data.vertices:
        if any(g.group in idx and g.weight >= wmin for g in v.groups):
            out.append(mw @ v.co)
    return out


def hand_names(side):
    s = "Right" if side == "R" else "Left"
    hb = tgt.data.bones["mixamorig:%sHand" % s]
    names = {hb.name}
    for b in hb.children_recursive:
        names.add(b.name)
    # Meshy's extra finger helpers hang off the forearm next to the hand
    fa = tgt.data.bones["mixamorig:%sForeArm" % s]
    for b in fa.children:
        if b.name.startswith("Bone_"):
            names.add(b.name)
            for c in b.children_recursive:
                names.add(c.name)
    return names


GRIP_TILT_DEG = 20.0      # handle tipped from square-to-forearm toward the elbow on the thumb side (hammer grip)
HANDLE_R_CAP = {"ardit": 0.036, "vashil": 0.026, "marund": 0.034}


FINGERS = ("Index", "Middle", "Ring", "Pinky")


def has_fingers(side):
    s = "Right" if side == "R" else "Left"
    n = sum(("mixamorig:%sHand%s1" % (s, f)) in tgt.data.bones for f in FINGERS)
    return n >= 3 and ("mixamorig:%sHandThumb1" % s) in tgt.data.bones


def thumb_dir(side, wrist, fdir):
    """direction from the hand toward the thumb side, perpendicular to the forearm.
    source per fighter: own thumb bone; else the mirrored other-side thumb; else (ardit, no finger bones)
    world-forward, chosen once from the rest close-up (palm faces the thigh, thumb forward)"""
    s, o = ("Right", "Left") if side == "R" else ("Left", "Right")
    wm = tgt.matrix_world
    bn = tgt.data.bones
    src = "forward"
    v = Vector((0, -1, 0))
    if SRC == "vashil":
        pass   # its only thumb chain (left) has all four joints at one point and points down the forearm: unusable
    elif "mixamorig:%sHandThumb1" % s in bn:
        v = wm @ bn["mixamorig:%sHandThumb1" % s].head_local - wrist; src = "own thumb bone"
    elif "mixamorig:%sHandThumb1" % o in bn:
        oh = wm @ bn["mixamorig:%sHand" % o].head_local
        v = wm @ bn["mixamorig:%sHandThumb1" % o].head_local - oh; v.x = -v.x; src = "mirrored %s thumb bone" % o.lower()
    v = v - fdir * v.dot(fdir)
    return v.normalized(), src


def measure(side):
    s = "Right" if side == "R" else "Left"
    wm = tgt.matrix_world
    hand = tgt.data.bones["mixamorig:%sHand" % s]
    fore = tgt.data.bones["mixamorig:%sForeArm" % s]
    wrist = wm @ hand.head_local
    fdir = ((wm @ fore.tail_local) - (wm @ fore.head_local)).normalized()
    pts = vg_verts(hand_names(side))
    pts = [p for p in pts if (p - wrist).dot(fdir) > -0.01]     # the fist: past the wrist
    tdir, src = thumb_dir(side, wrist, fdir)
    T_RANGE, B_RANGE = range(-15, 46, 3), range(-12, 13, 3)
    if has_fingers(side):
        # real fingers: the handle runs along the knuckle row (pinky MCP -> index MCP, tip out of the thumb side)
        # with at most the natural 0-20 deg diagonal (pinky end toward the heel of the hand), and stays in the palm plane
        fs = [f for f in FINGERS if ("mixamorig:%sHand%s1" % (s, f)) in tgt.data.bones]
        kl = (wm @ tgt.data.bones["mixamorig:%sHand%s1" % (s, fs[0])].head_local) - (wm @ tgt.data.bones["mixamorig:%sHand%s1" % (s, fs[-1])].head_local)
        kl = kl - fdir * kl.dot(fdir)
        tdir = kl.normalized(); src = "knuckle row (%s1 -> %s1 bones)" % (fs[-1].lower(), fs[0].lower())
        T_RANGE, B_RANGE = range(-20, 1, 4), range(0, 1)   # anatomical diagonal: pinky end toward the heel
    # anatomical start: tip leaves on the thumb side, square to the forearm. Then a bounded search turns it
    # (tilt toward elbow/fingers within -15..+45 deg, toward palm/back within +-12 deg so the line cannot
    # leave through the back of the hand) to the direction that reads best in idle/run/attack1.
    back = fdir.cross(tdir).normalized()
    hand_bone = "mixamorig:%sHand" % s
    hrest = (wm @ hand.matrix_local).to_3x3().normalized()
    poses = []
    ad = tgt.animation_data or tgt.animation_data_create()
    for role, wgt in (("idle", 2.0), ("run", 1.5), ("attack1", 1.0)):
        act = actions[role]; ad.action = act
        try:
            ad.action_slot = act.slots[0]
        except Exception:
            pass
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        for k in range(9):
            bpy.context.scene.frame_set(f0 + round((f1 - f0) * k / 8))
            hp = (wm @ tgt.pose.bones[hand_bone].matrix).to_3x3().normalized()
            poses.append((role, wgt, hp @ hrest.inverted()))
    ad.action = None
    for pb in tgt.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
    bpy.context.scene.frame_set(0)
    inward_sign = 1.0 if side == "R" else -1.0     # right hand sits at -X: +X is toward/over the body
    def score(ax):
        tot = wsum = 0.0
        for role, wgt, R_ in poses:
            d = R_ @ ax
            inward = d.x * inward_sign
            tot += wgt * (d.z + 0.6 * (-d.y) - 2.0 * max(0.0, inward - 0.25)); wsum += wgt
        return tot / wsum
    best = None
    for ti in T_RANGE:
        for bi in B_RANGE:
            a_ = (tdir * math.cos(math.radians(ti)) - fdir * math.sin(math.radians(ti)))
            a_ = (a_ * math.cos(math.radians(bi)) + back * math.sin(math.radians(bi))).normalized()
            sc = score(a_)
            if best is None or sc > best[0]:
                best = (sc, a_, ti, bi)
    _, axis, tilt_deg, back_deg = best
    if has_fingers(side):
        return {"side": side, "direction_source": src, "tilt_toward_elbow_deg": tilt_deg,
                "axis": [round(x, 4) for x in axis], "axis_vs_forearm_deg": round(math.degrees(axis.angle(fdir)), 1)}, None, axis, fdir
    # fist centre in the plane across the handle: midpoint of the fist's extents (not the vertex centroid,
    # which leans toward the denser back-of-hand / wrist side)
    e1 = fdir - axis * fdir.dot(axis); e1.normalize()
    e2 = axis.cross(e1).normalized()
    c0 = sum(pts, Vector()) / len(pts)
    def span(d, P):
        pr = [(p - c0).dot(d) for p in P]
        return min(pr), max(pr)
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(body, dg)
    bwi = body.matrix_world.inverted(); bw3 = body.matrix_world.to_3x3()
    def near(q):
        ql = bwi @ q
        loc, nor, _, _ = bvh.find_nearest(ql)
        return ql, loc, nor
    RAYS = [Vector(v).normalized() for v in ((0.31, 0.27, 0.91), (-0.83, 0.41, -0.38), (0.22, -0.95, 0.19))]
    def crossings(ql, d):
        n = 0; o = ql.copy()
        for _ in range(64):
            hit = bvh.ray_cast(o, d)
            if hit[0] is None:
                break
            n += 1; o = hit[0] + d * 1e-5
        return n
    def inside(q):
        # ray parity in three skew directions, majority vote: single-layer robe sleeves / gauntlet cuffs
        # fooled the nearest-face-normal test (a point in the sleeve cavity read as inside)
        ql = bwi @ q
        return sum(crossings(ql, d) % 2 for d in RAYS) >= 2
    # fist centre = the DEEPEST point inside the closed hand (largest distance to the skin), searched on a
    # 6 mm grid over the hand past the first quarter of its length - the vertex centroid sat at the wrist on
    # Vashil and the handle ran over the back of the hand
    a0, a1 = span(axis, pts); f0_, f1_ = span(fdir, pts)
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    step = 0.006; bestd = None
    nx, ny, nz = (int((hi[i] - lo[i]) / step) + 1 for i in range(3))
    for ix in range(nx):
        for iy in range(ny):
            for iz in range(nz):
                q = lo + Vector((ix, iy, iz)) * step
                along = (q - c0).dot(fdir)
                if along < f0_ + 0.25 * (f1_ - f0_) or along > f1_ - 0.1 * (f1_ - f0_):
                    continue
                if not inside(q):
                    continue
                ql, loc, nor = near(q)
                dd = (bw3 @ (loc - ql)).length
                if bestd is None or dd > bestd[0]:
                    bestd = (dd, q.copy())
    depth, c = bestd
    grip_mode = "solid fist: handle through the deepest point inside the hand"
    # an OPEN grip (a ring between thumb and fingers, as Vashil's hand is modelled) beats any solid point:
    # look for a tunnel - a point OUTSIDE the skin that the hand encloses on all 8 sides across the handle
    bl3 = bwi.to_3x3()
    def enclosure(q, ax, maxd=0.07):
        u_ = ax.orthogonal().normalized(); w_ = ax.cross(u_).normalized()
        ql = bwi @ q; hits = 0; mind = 9.0
        for j in range(8):
            ang = 2 * math.pi * j / 8
            d = (u_ * math.cos(ang) + w_ * math.sin(ang))
            hit = bvh.ray_cast(ql, (bl3 @ d).normalized(), maxd * 2)
            if hit[0] is not None:
                dd = (bw3 @ (hit[0] - ql)).length
                if dd <= maxd:
                    hits += 1; mind = min(mind, dd)
        return hits, mind
    tbest = None
    st = 0.005
    nx, ny, nz = (int((hi[i] - lo[i]) / st) + 1 for i in range(3))
    for ix in range(nx):
        for iy in range(ny):
            for iz in range(nz):
                q = lo + Vector((ix, iy, iz)) * st
                along = (q - c0).dot(fdir)
                if along < f0_ + 0.25 * (f1_ - f0_):
                    continue
                ql, loc, nor = near(q)
                if loc is None or (bw3 @ (loc - ql)).length > 0.04 or inside(q):
                    continue
                h, md = enclosure(q, tdir)
                if h == 8 and (tbest is None or md > tbest[0]):
                    tbest = (md, q.copy())
    if tbest is not None and tbest[0] >= 0.012:
        clear0, c_ring = tbest
        # re-choose the direction among the same bounded candidates, keeping only those that stay clear
        # through the ring (enclosed on all sides at the centre and 1 cm either way)
        best = None
        for ti in range(-15, 46, 3):
            for bi in range(-12, 13, 3):
                a_ = (tdir * math.cos(math.radians(ti)) - fdir * math.sin(math.radians(ti)))
                a_ = (a_ * math.cos(math.radians(bi)) + back * math.sin(math.radians(bi))).normalized()
                ok = True; mcl = 9.0
                for off in (-0.01, 0.0, 0.01):
                    h, md = enclosure(c_ring + a_ * off, a_)
                    if h < 8 or md < 0.6 * clear0:
                        ok = False; break
                    mcl = min(mcl, md)
                if ok:
                    sc = score(a_)
                    if best is None or sc > best[0]:
                        best = (sc, a_, ti, bi, mcl)
        if best is not None:
            _, axis, tilt_deg, back_deg, clear = best
            c = c_ring      # only now: a ring that no allowed handle direction passes through is not a grip
            depth = clear     # for the radius cap below: the handle must fit the ring
            grip_mode = "open grip: handle through the ring the hand encloses (clearance %.4f m)" % clear
            e1 = fdir - axis * fdir.dot(axis); e1.normalize()
            e2 = axis.cross(e1).normalized()
    e1 = fdir - axis * fdir.dot(axis); e1.normalize()
    e2 = axis.cross(e1).normalized()
    core = [p for p in pts if abs((p - c).dot(axis)) < 0.25 * (a1 - a0)]
    l1 = span(e1, core); l2 = span(e2, core)
    thick = l2[1] - l2[0]; length = l1[1] - l1[0]; width = a1 - a0
    radius = min(0.24 * min(thick, length), HANDLE_R_CAP[FID], 0.95 * depth)
    # handle surface samples across the middle 60% of the fist span
    tot = ins = 0
    for k in range(9):
        tt = (k / 8 - 0.5) * 0.6 * width      # middle 60% of the fist width, centred on the grip
        for j in range(16):
            ang = 2 * math.pi * j / 16
            q = c + axis * tt + (e1 * math.cos(ang) + e2 * math.sin(ang)) * radius
            tot += 1; ins += inside(q)
    # where the handle centre-line leaves the fist on each side (m from centre)
    def exit_at(sign):
        d = 0.0
        while d < 0.6:
            if not inside(c + axis * sign * d):
                return round(d, 4)
            d += 0.002
        return None
    # clearance: nearest skin distance from the handle line inside the fist minus the radius (<0 = skin cuts the handle wall is fine;
    # the check that matters is that the line stays inside the skin until it exits at the thumb and pinky sides)
    m = {
        "side": side, "grip_mode": grip_mode, "direction_source": src, "tilt_toward_elbow_deg": tilt_deg, "turn_toward_back_of_hand_deg": back_deg, "anatomical_vs_chosen_deg": round(math.degrees(axis.angle(tdir)), 1),
        "fist_centre": [round(x, 4) for x in c], "centre_shift_from_vertex_centroid_m": round((c - c0).length, 4), "centre_depth_inside_skin_m": round(depth, 4),
        "wrist_to_axis_m": round(((wrist - c) - axis * (wrist - c).dot(axis)).length, 4),
        "fist_width_along_handle_m": round(width, 4), "fist_thickness_m": round(thick, 4), "fist_length_m": round(length, 4),
        "handle_radius_m": round(radius, 4),
        "axis": [round(x, 4) for x in axis], "axis_vs_forearm_deg": round(math.degrees(axis.angle(fdir)), 1),
        "handle_surface_inside_fist_frac": round(ins / tot, 3),
        "centre_line_exit_thumb_side_m": exit_at(+1), "centre_line_exit_pinky_side_m": exit_at(-1),
    }
    return m, c, axis, fdir


def close_fingers(side, m, axis, fdir):
    """OPEN modelled hand with real finger bones (re-roll): put the handle across the palm in front of the
    knuckle row, then flex every finger joint (and the thumb) around it until the finger skin meets the handle
    surface, measured; bake that grip into the rest pose so every clip keeps it (finger channels are dropped)."""
    from mathutils.bvhtree import BVHTree
    s = "Right" if side == "R" else "Left"
    wm = tgt.matrix_world
    bn = tgt.data.bones
    chains = {}
    for f in FINGERS + ("Thumb",):
        ch = [f"mixamorig:{s}Hand{f}{i}" for i in (1, 2, 3, 4) if f"mixamorig:{s}Hand{f}{i}" in bn]
        if len(ch) >= 3:
            chains[f] = ch
    knuck = [wm @ bn[ch[0]].head_local for f, ch in chains.items() if f != "Thumb"]
    tips = [wm @ bn[ch[-1]].tail_local for f, ch in chains.items() if f != "Thumb"]
    k = sum(knuck, Vector()) / len(knuck)
    # palm normal: across the handle and the forearm, signed toward the side the relaxed fingers curl to
    pn = axis.cross(fdir).normalized()
    if sum(((t - k).dot(pn) for t in tips)) < 0:
        pn = -pn
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(body, dg)
    bwi = body.matrix_world.inverted(); bw3 = body.matrix_world.to_3x3(); bl3 = bwi.to_3x3()
    # palm skin in front of the knuckle row: first surface hit along the palm normal, starting just behind it
    o = bwi @ (k - pn * 0.003)
    hit = bvh.ray_cast(o, (bl3 @ pn).normalized(), 0.2)
    palm_skin = (bw3 @ (hit[0] - o)).length - 0.003 if hit[0] is not None else 0.02
    span = max((a - b).length for a in knuck for b in knuck)
    radius = min(HANDLE_R_CAP[FID], 0.25 * span)
    gap = 0.002
    # handle centre: in front of the palm at the knuckle row, set back toward the wrist by a third of a proximal
    # phalanx (the grip crease), off the skin by radius + gap
    prox = sum(bn[ch[0]].length for f, ch in chains.items() if f != "Thumb") / max(1, len(chains) - 1)
    c = k - fdir * (prox / 3) + pn * (palm_skin + radius + gap)
    # finger thickness per bone: mean distance of its weighted verts to the bone segment
    def fthick(bname):
        g = body.vertex_groups.get(bname)
        if g is None:
            return 0.008
        b = bn[bname]; h = wm @ b.head_local; t = wm @ b.tail_local; d = (t - h); L = d.length; d = d / max(L, 1e-6)
        ds = []
        for v in body.data.vertices:
            for gg in v.groups:
                if gg.group == g.index and gg.weight >= 0.5:
                    p = body.matrix_world @ v.co; u = max(0.0, min(L, (p - h).dot(d)))
                    ds.append((p - (h + d * u)).length)
        return sum(ds) / len(ds) if ds else 0.008
    def seg_line(h, t):
        best = 9.0
        for i in range(7):
            p = h + (t - h) * (i / 6)
            q = p - c; best = min(best, (q - axis * q.dot(axis)).length)
        return best
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="POSE")
    for pb in tgt.pose.bones:
        pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    ft = {b: fthick(b) for ch in chains.values() for b in ch}
    report = {}
    awi3 = tgt.matrix_world.inverted().to_3x3()
    ax_l = (awi3 @ axis).normalized()          # handle axis in armature space (rotations are applied there)
    c_l = tgt.matrix_world.inverted() @ c
    def perp(v):
        return v - ax_l * v.dot(ax_l)
    # 1) curl every finger into a natural power grip (MCP/PIP/DIP), hinge = the bone's local X signed so the tip
    #    goes to the palm side; 2) find the TUNNEL the curled hand encloses around the knuckle-row axis (the point
    #    the skin surrounds on all 8 sides with the most room); 3) handle centre = that point, radius = room - gap.
    #    Tightest curl that still leaves room for the target handle wins.
    curls = {}
    for f, ch in chains.items():
        pbs = [tgt.pose.bones[b] for b in ch]
        base = [pb.matrix_basis.copy() for pb in pbs[:3]]
        def set_angles(angs, sg, pbs=pbs, base=base):
            for j in range(3):
                pbs[j].matrix_basis = base[j] @ Matrix.Rotation(math.radians(angs[j]) * sg, 4, "X")
        def tip(pbs=pbs):
            bpy.context.view_layer.update()
            return wm @ (pbs[3].head if len(pbs) > 3 else pbs[2].tail)
        set_angles((0, 0, 0), 1); t0 = tip(); set_angles((20, 20, 20), 1); t1 = tip(); set_angles((0, 0, 0), 1)
        curls[f] = (set_angles, 1 if (t1 - t0).dot(pn) > 0 else -1)
    def apply_curl(fing, thumb):
        for f, (fn, sg) in curls.items():
            fn(thumb if f == "Thumb" else fing, sg)
        bpy.context.view_layer.update()
    r_target = radius
    u_ = axis.orthogonal().normalized(); w_ = axis.cross(u_).normalized()
    dirs = [(u_ * math.cos(2 * math.pi * j / 8) + w_ * math.sin(2 * math.pi * j / 8)) for j in range(8)]
    def tunnel():
        dg = bpy.context.evaluated_depsgraph_get()
        bv = BVHTree.FromObject(body, dg)
        def inside(q):
            ql = bwi @ q; n_odd = 0
            for d in ((0.31, 0.27, 0.91), (-0.83, 0.41, -0.38), (0.22, -0.95, 0.19)):
                d = Vector(d).normalized(); o = ql.copy(); n = 0
                for _ in range(64):
                    h = bv.ray_cast(o, d)
                    if h[0] is None:
                        break
                    n += 1; o = h[0] + d * 1e-5
                n_odd += n % 2
            return n_odd >= 2
        def encl(q):
            ql = bwi @ q; mind = 9.0
            for d in dirs:
                h = bv.ray_cast(ql, (bl3 @ d).normalized(), 0.08)
                if h[0] is None:
                    return 0.0
                mind = min(mind, (bw3 @ (h[0] - ql)).length)
            return mind
        P = [wm @ tgt.pose.bones[b].head for ch in chains.values() for b in ch] + [k]
        lo = Vector((min(p.x for p in P), min(p.y for p in P), min(p.z for p in P))) - Vector((0.02, 0.02, 0.02))
        hi = Vector((max(p.x for p in P), max(p.y for p in P), max(p.z for p in P))) + Vector((0.02, 0.02, 0.02))
        st = 0.004; best = (0.0, None)
        n = [int((hi[i] - lo[i]) / st) + 1 for i in range(3)]
        for ix in range(n[0]):
            for iy in range(n[1]):
                for iz in range(n[2]):
                    q = lo + Vector((ix, iy, iz)) * st
                    e = encl(q)
                    if e > best[0] and not inside(q):
                        best = (e, q.copy())
        return best
    # candidate power-grip curls (MCP, PIP, DIP) x thumb wraps; keep the snuggest that fits the target handle,
    # else the roomiest
    PRESETS = [(70, 95, 65), (80, 75, 50), (85, 60, 40), (60, 80, 55), (90, 50, 30), (75, 85, 55)]
    THUMBS = [(15, 35, 25), (0, 15, 10), (25, 45, 30)]
    found = []
    for fing in PRESETS:
        for th in THUMBS:
            apply_curl(fing, th)
            room, q = tunnel()
            found.append((room, fing, th, q))
            log("curl %s thumb %s: tunnel room %.4f m" % (fing, th, room))
    fits = [x for x in found if x[3] is not None and x[0] >= r_target + gap]
    pick = min(fits, key=lambda x: x[0]) if fits else max(found, key=lambda x: x[0])
    room, fing, th, c = pick
    if c is None or room < 0.008 + gap:
        raise SystemExit("no grip tunnel found for %s: the curled hand does not enclose a handle" % side)
    apply_curl(fing, th)
    scale = {"fingers_mcp_pip_dip_deg": fing, "thumb_deg": th, "tunnel_room_m": round(room, 4)}
    radius = min(r_target, room - gap)
    # per finger refinement around the chosen handle: each finger (and the thumb) independently gets the
    # MCP/PIP/DIP flex whose skin comes closest to the handle without entering it (target gap 2 mm)
    vidx = {}
    for f, ch in chains.items():
        gi = {body.vertex_groups[b].index for b in ch if b in body.vertex_groups}
        vidx[f] = [v.index for v in body.data.vertices if any(g.group in gi and g.weight >= 0.5 for g in v.groups)]
    mw = body.matrix_world
    def gaps(f):
        dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); evm = ev.to_mesh()
        ds = []
        for i in vidx[f]:
            q_ = mw @ evm.vertices[i].co - c
            ds.append((q_ - axis * q_.dot(axis)).length - radius)
        ev.to_mesh_clear()
        return ds
    # palm first: if palm skin (hand-bone verts) enters the handle, slide the handle out along the palm normal
    hb = "mixamorig:%sHand" % s
    vidx["_palm"] = [v.index for v in body.data.vertices
                     if any(g.group == body.vertex_groups[hb].index and g.weight >= 0.5 for g in v.groups)] if hb in body.vertex_groups else []
    palm_push = 0.0
    if vidx["_palm"]:
        pg = gaps("_palm")
        if pg and min(pg) < gap:
            palm_push = gap - min(pg)
            c = c + pn * palm_push
    # then each digit: ONE coupled curl amount t (MCP:PIP:DIP = 80:90:60, thumb 30:50:35) - natural looking and
    # it keeps Meshy's finger skinning inside the range it deforms cleanly - closest to the handle without entering
    for f, (fn, sg) in curls.items():
        full = (30, 50, 35) if f == "Thumb" else (80, 90, 60)
        best = None
        for ti in range(-4, 23):
            t = ti / 20.0
            ang = tuple(round(x * t) for x in full)
            fn(ang, sg); bpy.context.view_layer.update()
            ds = gaps(f)
            if not ds:
                continue
            mg = min(ds); near5 = sum(1 for x in ds if 0 <= x < 0.005)
            cost = 100 * max(0.0, -mg) + abs(mg - gap)
            if best is None or cost < best[0]:
                best = (cost, ang, mg, near5, sum(1 for x in ds if x < 0), t)
        _, ang, mg, near5, ins, t = best
        fn(ang, sg); bpy.context.view_layer.update()
        report[f] = {"curl_amount": t, "flex_mcp_pip_dip_deg": list(ang), "closest_skin_gap_m": round(mg, 4),
                     "skin_verts_within_5mm": near5, "skin_verts_inside_handle": ins}
    report["_palm_push_m"] = round(palm_push, 4)
    report["_start"] = scale
    log("palm normal", [round(x, 3) for x in pn], "handle axis", [round(x, 3) for x in axis])
    bpy.ops.object.mode_set(mode="OBJECT")
    # bake: deform the mesh by the grip pose, then make that pose the rest pose
    mod = next(md for md in body.modifiers if md.type == "ARMATURE")
    before = [v.co.copy() for v in body.data.vertices]
    log("bake: meshes", [o.name for o in bpy.context.scene.objects if o.type == "MESH"], "shape keys", bool(body.data.shape_keys),
        "mode", bpy.context.mode)
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    with bpy.context.temp_override(object=body, active_object=body, selected_objects=[body]):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    moved = max((v.co - b0).length for v, b0 in zip(body.data.vertices, before))
    log("bake: max vertex move from the finger curl %.4f m" % moved)
    if moved < 1e-4:
        raise SystemExit("finger curl did not reach the mesh")
    nm = body.modifiers.new("Armature", "ARMATURE"); nm.object = tgt
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    # mesh check after baking: finger/palm skin inside the handle cylinder (penetration) and the closest gap
    hand_set = hand_names(side)
    pts = vg_verts(hand_set, 0.3)
    span_a = [((p - c).dot(axis)) for p in pts]
    a0, a1 = min(span_a), max(span_a)
    inside = 0; ring = []
    for p in pts:
        q = p - c; t = q.dot(axis)
        if a0 * 0.8 < t < a1 * 0.8:
            r = (q - axis * t).length
            if r < radius:
                inside += 1
            ring.append(r - radius)
    ring.sort()
    m2 = dict(m)
    for kx in ("fist_centre", "centre_shift_from_vertex_centroid_m", "centre_depth_inside_skin_m", "wrist_to_axis_m",
               "handle_surface_inside_fist_frac", "centre_line_exit_thumb_side_m", "centre_line_exit_pinky_side_m",
               "fist_thickness_m", "fist_length_m", "fist_width_along_handle_m"):
        m2.pop(kx, None)
    m2.update({"grip_mode": "real finger bones closed around the handle (baked into rest)",
               "handle_centre": [round(x, 4) for x in c], "handle_radius_m": round(radius, 4),
               "palm_skin_m": round(palm_skin, 4), "knuckle_span_m": round(span, 4), "target_gap_m": gap,
               "fingers": report, "hand_skin_verts_inside_handle": inside,
               "hand_skin_closest_gaps_m": [round(x, 4) for x in ring[:5]],
               "hand_skin_verts_within_5mm_of_handle": sum(1 for x in ring if x < 0.005)})
    return m2, c


grips = {}
# v4 body-only test (dunsom_v4: Meshy dropped the held lamp-staff): no prop -> no grip to close
NOPROP = (not V3) and not PROPS
for side in (() if (V3 or NOPROP) else ("R", "L") if FID == "ardit" else ("R",)):
    m, c, axis, fdir = measure(side)
    if has_fingers(side):
        m, c = close_fingers(side, m, axis, fdir)
    grips[side] = (m, c, axis, fdir)
    log("grip", json.dumps(m))


# ---------------------------------------------------------------- rename to VALE_BIPED_1 + extra bones
MAP = {"Hips": "hips", "Spine": "spine", "Spine1": "x_spinemid", "Spine2": "chest", "Neck": "neck", "Head": "head",
       "HeadTop_End": "x_headtop"}
for s, t in (("Left", "L"), ("Right", "R")):
    MAP.update({f"{s}Shoulder": f"shoulder.{t}", f"{s}Arm": f"upper_arm.{t}", f"{s}ForeArm": f"forearm.{t}",
                f"{s}Hand": f"hand.{t}", f"{s}UpLeg": f"thigh.{t}", f"{s}Leg": f"shin.{t}", f"{s}Foot": f"foot.{t}",
                f"{s}ToeBase": f"toe.{t}", f"{s}Toe_End": f"x_toeend_{t.lower()}"})
    for fing in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
        for i, l in zip("1234", "abcd"):
            MAP[f"{s}Hand{fing}{i}"] = f"x_{fing.lower()}{l}_{t.lower()}"

bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="EDIT")
eb = tgt.data.edit_bones
RENAMED = {}
for b in list(eb):
    n = b.name
    if n.startswith("mixamorig:"):
        k = n.split(":", 1)[1]
        b.name = MAP.get(k, "x_" + k.lower().replace("_", ""))
    elif n.startswith("Bone_"):
        b.name = "x_aux" + n.split("_")[1]
    elif n == "headfront":
        b.name = "x_headfront"
    RENAMED[n] = b.name
# the clip actions are not assigned to the armature, so Blender did not rewrite their channel paths: do it here
for act in actions.values():
    try:
        fcs = act.layers[0].strips[0].channelbag(act.slots[0]).fcurves
    except Exception:
        fcs = act.fcurves
    for fc in fcs:
        if '"' in fc.data_path:
            old_n = fc.data_path.split('"')[1]
            if old_n in RENAMED:
                fc.data_path = fc.data_path.replace('"%s"' % old_n, '"%s"' % RENAMED[old_n])
            grp = fc.group
            if grp is not None and grp.name in RENAMED:
                grp.name = RENAMED[grp.name]
# root at the origin
root = eb.new("root"); root.head = (0, 0, 0); root.tail = (0, 0.25, 0)
eb["hips"].parent = root

# armature-space <-> world (glTF import leaves the armature object at identity in practice; stay general)
aw = tgt.matrix_world.copy(); aw_inv = aw.inverted()


def add_bone(name, parent, head_w, ydir_w, length=0.12, roll_ref=None):
    b = eb.new(name)
    h = aw_inv @ head_w
    t = aw_inv @ (head_w + ydir_w.normalized() * length)
    b.head, b.tail = h, t
    if roll_ref is not None:
        b.align_roll(aw_inv.to_3x3() @ roll_ref)
    b.parent = eb[parent]
    return b


if V3X:
    V3W.add_sockets(add_bone, SEG, tgt, body, log)
    for _t in ("R", "L"):      # the free hand still gets its prop socket (catalog weapon_r / weapon_l)
        if "prop." + _t not in eb:
            hl = eb["hand." + _t]
            b = eb.new("prop." + _t); b.head = hl.tail.copy(); b.tail = hl.tail + (hl.tail - hl.head); b.parent = hl
elif V3:
    _P = V3W._co(body)
    _fc = Vector(_P[SEG["fist"]].mean(axis=0))
    _ax = (Vector(_P[SEG["tip"]]) - Vector(_P[SEG["butt"]])).normalized()
    add_bone("prop.R", "hand.R", _fc, _ax, roll_ref=Vector((0, -1, 0)))
    add_bone("x_spear_tip", "hand.R", Vector(_P[SEG["tip"]]), _ax, length=0.06)
    add_bone("x_pavise_top", "forearm.L", Vector(_P[SEG["shield_top"]]), Vector((0, 0, 1)), length=0.06)
elif NOPROP:
    for _t in ("R", "L"):      # catalog sockets weapon_r / weapon_l still need a bone
        hl = eb["hand." + _t]
        b = eb.new("prop." + _t); b.head = hl.tail.copy(); b.tail = hl.tail + (hl.tail - hl.head); b.parent = hl
    if HESMI:
        # catalog sockets measured on the mesh at rest: the stone fists (centre of the vertices weighted to each hand
        # and its fingers), the back rack's top and the middle shard (the shards rise behind the head)
        import numpy as _np
        _mw = body.matrix_world; _P = _np.array([(_mw @ v.co)[:] for v in body.data.vertices])
        _gn = {g.index: g.name for g in body.vertex_groups}
        _dom = [(_gn.get(max(v.groups, key=lambda g: g.weight).group, "") if v.groups else "") for v in body.data.vertices]
        for _t, _side in (("r", "Right"), ("l", "Left")):
            _m = _np.array([("mixamorig:%sHand" % _side) in d or d == "hand." + _t.upper()
                            or (d.startswith("x_") and d.endswith("_" + _t) and any(f in d for f in ("thumb", "index", "middle", "ring", "pinky")))
                            for d in _dom])
            _c = Vector(_P[_m].mean(axis=0)); _hb = eb["hand." + _t.upper()]
            add_bone("x_fist_" + _t, "hand." + _t.upper(), _c, (aw @ _hb.tail) - (aw @ _hb.head), length=0.06)
        _hd = aw @ eb["head"].head
        _back = (_P[:, 1] > _hd.y + 0.05) & (_P[:, 2] > _hd.z - 0.25)     # behind the head (+Y = back), above the shoulders
        _top = _P[_back][_np.argmax(_P[_back][:, 2])]
        add_bone("x_rack_top", "chest", Vector(_top), Vector((0, 0, 1)), length=0.06)
        _mid = _back & (_np.abs(_P[:, 0] - _hd.x) < 0.08)
        _sm = Vector(_P[_mid].mean(axis=0)) if _mid.any() else Vector(_top) - Vector((0, 0, 0.25))
        add_bone("x_shard_mid", "chest", _sm, Vector((0, 0, 1)), length=0.06)
        log("hesmi sockets: fists, rack top %s, shard mid %s (%d back verts)" % (tuple(round(x, 2) for x in _top),
            tuple(round(x, 2) for x in _sm), int(_back.sum())))
else:
    mR, cR, axR, fR = grips["R"]
    add_bone("prop.R", "hand.R", cR, axR, roll_ref=fR)
if "L" in grips:
    mL, cL, axL, fL = grips["L"]
    add_bone("prop.L", "hand.L", cL, axL, roll_ref=fL)
elif V3X or NOPROP:
    pass
else:
    hl = eb["hand.L"]
    b = eb.new("prop.L"); b.head = hl.tail.copy(); b.tail = hl.tail + (hl.tail - hl.head); b.parent = hl
bpy.ops.object.mode_set(mode="OBJECT")


# ---------------------------------------------------------------- props (built along +Y, grip at origin)
def mat(name, rgb, rough=0.55, metal=0.0, emis=None, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (*rgb, 1)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    if emis is not None:
        bs.inputs["Emission Color"].default_value = (*emis, 1)
        bs.inputs["Emission Strength"].default_value = 1.0
    return m


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# style fit: same accent as the old models (dark slate, roughness 0.25, no metal); the game drives its emissive
ACCENT = mat("accent", srgb("#293038"), 0.25, 0.0, emis=(0.0, 0.0, 0.0))


def cyl(bm, r0, r1, y0, y1, seg=12, x=0.0, z=0.0):
    geom = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=(y1 - y0))
    vs = geom["verts"]
    bmesh.ops.rotate(bm, verts=vs, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-90), 3, "X"))
    bmesh.ops.translate(bm, verts=vs, vec=(x, (y0 + y1) / 2, z))
    return vs


def box(bm, sx, sy, sz, cx=0.0, cy=0.0, cz=0.0):
    geom = bmesh.ops.create_cube(bm, size=1.0)
    vs = geom["verts"]
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=vs)
    bmesh.ops.translate(bm, verts=vs, vec=(cx, cy, cz))
    return vs


def part(name, build, mats):
    """build(bm) -> list of (verts, material index); returns an object in grip-local space"""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    groups = build(bm)
    bm.verts.ensure_lookup_table()
    for f in bm.faces:
        f.smooth = False
    # assign material per vertex group
    for vs, mi in groups:
        vset = set(vs)
        for f in bm.faces:
            if all(v in vset for v in f.verts):
                f.material_index = mi
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


R = SEG["shaft_r"] if V3 else (0.03 if NOPROP else mR["handle_radius_m"])
H_ = tgt.dimensions.z if False else None
sockets_extra = {}
props = []
if "spear" in PROPS:
    wood = mat("spear_shaft", srgb("#7a5a3a"), 0.7); steel = mat("spear_steel", srgb("#c9d3de"), 0.45, 0.15)   # no env map in game: high metal rendered black
    # in-game read (CMP_ardit_old_vs_new): the 2.8 m spear dominated the silhouette; 2.2 m keeps it a spear, not a pole
    L0, L1 = -0.70, 1.50   # butt below the grip, tip above (m along +Y)
    def b_spear(bm):
        g = [(cyl(bm, R, R, L0, L1 - 0.32), 0)]
        g.append((cyl(bm, R * 1.5, R * 1.5, L1 - 0.36, L1 - 0.30), 2))       # accent binding
        g.append((cyl(bm, 0.075, 0.0, L1 - 0.32, L1, seg=4), 1))             # four-sided spire tip
        g.append((cyl(bm, R * 1.3, R * 1.1, L0 - 0.06, L0, seg=8), 1))       # butt cap
        return g
    sp = part("spear", b_spear, [wood, steel, ACCENT]); props.append((sp, "prop.R"))
    sockets_extra["x_spear_tip"] = ("prop.R", Vector((0, L1, 0)))
if "pavise" in PROPS:
    # in-game read: the pale glass face (and the accent face) drew as a flat white card; dawnglass cyan instead, the
    # rim glows with the game-driven accent like the old model's glow trim
    glass = mat("pavise_glass", srgb("#2FA8D8"), 0.35, 0.0, emis=(0.02, 0.10, 0.16))
    frame = mat("pavise_frame", srgb("#5B7FB5"), 0.55, 0.15)
    W, Hh, T = 0.78, 1.38, 0.05
    def b_pav(bm):
        g = [(box(bm, W - 0.08, Hh - 0.08, T, 0, 0, 0), 0)]
        for (sx, sy, cx, cy) in ((W, 0.06, 0, Hh / 2 - 0.03), (W, 0.06, 0, -Hh / 2 + 0.03), (0.06, Hh, W / 2 - 0.03, 0), (0.06, Hh, -W / 2 + 0.03, 0)):
            g.append((box(bm, sx, sy, T + 0.03, cx, cy, 0), 1))
        g.append((box(bm, 0.06, Hh * 0.8, T + 0.05, 0, 0, 0), 1))  # centre rib
        g.append((box(bm, 0.12, 0.12, T + 0.07, 0, Hh * 0.18, 0), 2))  # accent boss
        return g
    pv = part("pavise", b_pav, [glass, ACCENT, frame]); props.append((pv, "forearm.L"))
    sockets_extra["x_pavise_top"] = ("forearm.L", None)
if "rod" in PROPS:
    chalk = mat("rod_chalk", srgb("#E1DCCF"), 0.6); grey = mat("rod_trim", srgb("#A7B5C2"), 0.5, 0.1)
    L0, L1 = -0.30, 1.05
    def b_rod(bm):
        g = [(cyl(bm, R, R * 0.85, L0, L1 - 0.08), 0)]
        g.append((cyl(bm, R * 1.9, R * 1.9, L1 - 0.10, L1 + 0.02, seg=10), 2))   # striking head (accent)
        return g
    rd = part("rod", b_rod, [chalk, grey, ACCENT]); props.append((rd, "prop.R"))
    sockets_extra["x_rod_head"] = ("prop.R", Vector((0, L1, 0)))
if "halo" in PROPS:
    chalk = mat("halo_chalk", srgb("#E1DCCF"), 0.5); bellg = mat("halo_glass", srgb("#cfe6f0"), 0.1, 0.0, emis=(0.04, 0.06, 0.07))
    def b_halo(bm):
        geom = bmesh.ops.create_circle(bm, cap_ends=False, segments=28, radius=0.24)
        ring = bmesh.ops.extrude_edge_only(bm, edges=bm.edges[:])
        g = []
        # thicken: make a torus-ish ring from 28 small boxes
        bmesh.ops.delete(bm, geom=list(bm.verts), context="VERTS")
        for i in range(28):
            a = 2 * math.pi * i / 28
            vs = box(bm, 0.06, 0.02, 0.02, 0.24 * math.cos(a), 0, 0.24 * math.sin(a))
            bmesh.ops.rotate(bm, verts=vs, cent=(0.24 * math.cos(a), 0, 0.24 * math.sin(a)), matrix=Matrix.Rotation(-a + math.pi / 2, 3, "Y"))
            g.append((vs, 0))
        for i in range(7):
            a = 2 * math.pi * i / 7
            x, z = 0.24 * math.cos(a), 0.24 * math.sin(a)
            g.append((cyl(bm, 0.0, 0.035, -0.075, -0.015, seg=8, x=x, z=z), 1))
            g.append((cyl(bm, 0.004, 0.004, -0.015, 0.0, seg=4, x=x, z=z), 2))
        return g
    hl = part("halo", b_halo, [chalk, bellg, ACCENT]); props.append((hl, "head"))
    sockets_extra["x_halo"] = ("head", None)
if "maul" in PROPS:
    wood = mat("maul_haft", srgb("#6b4a2e"), 0.75); stone = mat("maul_stone", srgb("#6E6358"), 0.85)
    L0, L1 = -0.22, 0.62   # chibi mason's maul: short haft, head about a fist and a half wide
    def b_maul(bm):
        g = [(cyl(bm, R, R, L0, L1), 0)]
        g.append((box(bm, 0.30, 0.16, 0.18, 0, L1 + 0.05, 0), 1))                 # ironstone head
        g.append((box(bm, 0.32, 0.04, 0.20, 0, L1 + 0.05, 0), 2))                 # accent band
        g.append((cyl(bm, R * 1.3, R * 1.3, L0 - 0.04, L0, seg=8), 1))
        return g
    ml = part("maul", b_maul, [wood, stone, ACCENT]); props.append((ml, "prop.R"))
    sockets_extra["x_maul_head"] = ("prop.R", Vector((0, L1 + 0.05, 0)))

# place props: grip-local (+Y along the bone, origin at the bone head) -> bone rest frame, skin rigidly
bpy.context.view_layer.update()
for ob, bone in props:
    bb = tgt.data.bones[bone]
    M = tgt.matrix_world @ bb.matrix_local     # bone rest frame (Y along the bone)
    if ob.name == "pavise":
        # strapped on the OUTSIDE of the left forearm, centred mid-forearm, face outward, long axis along the forearm
        fa_len = bb.length
        M = M @ Matrix.Translation((0, fa_len * 0.55, 0))
        # bone X points roughly to the back/front; push outward along the arm's world-up side
        out = (M.to_3x3() @ Vector((0, 0, 1))).normalized()
        M = Matrix.Translation(out * 0.11) @ M
    if ob.name == "halo":
        M = tgt.matrix_world @ Matrix.Translation(bb.head_local + Vector((0, 0, 0.30)))
    ob.matrix_world = M
    bpy.context.view_layer.update()
    ob.data.transform(ob.matrix_world); ob.matrix_world = Matrix.Identity(4)
    vg = ob.vertex_groups.new(name=bone)
    vg.add(list(range(len(ob.data.vertices))), 1.0, "REPLACE")
    ob.parent = tgt
    mod = ob.modifiers.new("arm", "ARMATURE"); mod.object = tgt

# socket empties as bones (sockets are bones/empties; bones survive the skinned export)
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.mode_set(mode="EDIT")
eb = tgt.data.edit_bones
for name, (parent, local) in sockets_extra.items():
    pb = eb[parent]
    if name == "x_pavise_top":
        pav = bpy.data.objects["pavise"]
        top = max((v.co for v in pav.data.vertices), key=lambda c: c.z)
        head = aw_inv @ top
    elif name == "x_halo":
        head = pb.head + Vector((0, 0, 0.30))
    else:
        Mb = pb.matrix
        head = Mb @ local
    b = eb.new(name); b.head = head; b.tail = head + (pb.tail - pb.head).normalized() * 0.06; b.parent = pb
bpy.ops.object.mode_set(mode="OBJECT")

# accent: v1 props carry it; v3 = the glass spearhead faces (the game tints it per viewer and flares it on wind-ups)
if V3:
    body.data.materials.append(ACCENT)
    ai = len(body.data.materials) - 1
    sh = SEG["spearhead"]
    nacc = 0
    for poly in body.data.polygons:
        if all(sh[v] for v in poly.vertices):
            poly.material_index = ai; nacc += 1
    log("v3 accent faces on the spearhead:", nacc)
elif HESMI:
    # accent = the glowing violet cracks in the stone gauntlets and the shards (the catalog's vfx signature #5C0EC2)
    sys.path.insert(0, HERE)
    import v3x_weapons as _VX
    import numpy as _np
    _gn = {g.index: g.name for g in body.vertex_groups}
    _dom = [(_gn.get(max(v.groups, key=lambda g: g.weight).group, "") if v.groups else "") for v in body.data.vertices]
    # the violet cracks are thin texture lines (no whole face samples violet at its centre: 0 faces on build 1), so
    # the accent is the three crystal shards on her back rack: pale faces behind the head and above the shoulders
    _mw = body.matrix_world; _P = _np.array([(_mw @ v.co)[:] for v in body.data.vertices])
    _hd = tgt.matrix_world @ tgt.data.bones["head"].head_local
    # measured (stored sRGB texels): the steel-grey shards read 0.40-0.60 and rise above z = head + 0.08 m (the rack
    # box and hood below are darker, 0.15-0.30)
    _reg = (_P[:, 1] > _hd.y + 0.05) & (_P[:, 2] > _hd.z + 0.08)
    _acc, _nacc = _VX._accent_faces(body, _reg, (0.50, 0.50, 0.52), 0.20, 0.40)
    body.data.materials.append(ACCENT)
    ai = len(body.data.materials) - 1; nacc = 0
    for poly in body.data.polygons:
        if all(_acc[v] for v in poly.vertices):
            poly.material_index = ai; nacc += 1
    log("hesmi accent faces (back shards):", nacc)
# ---------------------------------------------------------------- export
for ob in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
    ob.select_set(True)
tgt.select_set(True)
# optional rest-pose grip renders straight from Blender (GRIPDBG=1): the handle and the hand with no viewer in between
if os.environ.get("GRIPDBG"):
    sc = bpy.context.scene; sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.color_type = "MATERIAL"
    sc.render.resolution_x = sc.render.resolution_y = 600
    gpos = tgt.matrix_world @ tgt.data.bones["prop.R"].head_local
    for i, d in enumerate((Vector((0, -1, 0)), Vector((-1, 0, 0)), Vector((1, 0.3, 0)), Vector((0, 0, -1)))):
        cam = bpy.data.objects.new("dbgcam%d" % i, bpy.data.cameras.new("dbgcam%d" % i)); sc.collection.objects.link(cam)
        d = d.normalized(); cam.location = gpos + d * 0.45
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y" if abs(d.z) < 0.9 else "X").to_euler(); cam.data.lens = 60
        sc.camera = cam; sc.render.filepath = os.path.join(PILOT, "shots", f"_bake_{FID}_{i}.png")
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam, do_unlink=True)

# posed check: where does the weapon point in idle / run / attack1? (Blender: -Y forward, +Z up, right hand at -X)
posed = {}
if any(n in PROPS for n in ("spear", "rod", "maul")):
    ad = tgt.animation_data or tgt.animation_data_create()
    for role in ("idle", "run", "attack1"):
        act = actions[role]
        ad.action = act
        try:
            ad.action_slot = act.slots[0]
        except Exception:
            pass
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        rows = []
        for k in range(9):
            fr = f0 + round((f1 - f0) * k / 8)
            bpy.context.scene.frame_set(fr)
            pb = tgt.pose.bones["prop.R"]
            M = tgt.matrix_world @ pb.matrix
            d = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
            g = M.to_translation()
            rows.append({"frame": fr, "up": round(d.z, 3), "forward": round(-d.y, 3), "outward": round(-d.x, 3),
                         "grip_x": round(g.x, 3)})
        n = len(rows)
        posed[role] = {
            "mean_up": round(sum(r["up"] for r in rows) / n, 3), "mean_forward": round(sum(r["forward"] for r in rows) / n, 3),
            "min_outward": min(r["outward"] for r in rows), "max_inward_toward_body": round(-min(r["outward"] for r in rows), 3),
            "frames": rows}
        log("posed", role, json.dumps({k: v for k, v in posed[role].items() if k != "frames"}))
    ad.action = None
    bpy.context.scene.frame_set(0)

# fighters_A 2026-12-18: THUMB_LATE="ry,rz" wraps the weapon-hand thumb round the haft AFTER every weapon step (base
# joint turned about its own Y then Z, values from bl_prop_v5's thumb search, meshy/<fid>_v5a/prop_attach_report.json).
# Done in the prop step instead, the changed fist made the carry grid pick another optimum and broke the authored keys.
# The clips do not key the thumb, so a new rest pose = the thumb pose in every clip.
if os.environ.get("THUMB_LATE"):
    _ry, _rz = (float(x) for x in os.environ["THUMB_LATE"].split(","))
    _ad = tgt.animation_data; _saved = _ad.action if _ad else None
    if _ad: _ad.action = None
    bpy.context.view_layer.objects.active = tgt; bpy.ops.object.mode_set(mode="POSE")
    for _pb in tgt.pose.bones:
        _pb.matrix_basis = Matrix.Identity(4)
    _tb = "x_thumba_r" if "x_thumba_r" in tgt.pose.bones else "mixamorig:RightHandThumb1"
    tgt.pose.bones[_tb].matrix_basis = Matrix.Rotation(math.radians(_ry), 4, "Y") @ Matrix.Rotation(math.radians(_rz), 4, "Z")
    bpy.context.view_layer.update(); bpy.ops.object.mode_set(mode="OBJECT")
    _thumb_v = None
    for _ob in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        _md = next((m for m in _ob.modifiers if m.type == "ARMATURE" and m.object == tgt), None)
        if not _md:
            continue
        _name = _md.name
        with bpy.context.temp_override(object=_ob, active_object=_ob, selected_objects=[_ob]):
            bpy.ops.object.modifier_apply(modifier=_name)
        _nm = _ob.modifiers.new(_name, "ARMATURE"); _nm.object = tgt
    bpy.context.view_layer.objects.active = tgt; bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode="OBJECT")
    if _ad: _ad.action = _saved
    bpy.context.view_layer.update()
    log("thumb late wrap on", _tb, "Y %+.0f Z %+.0f deg" % (_ry, _rz))

if V3 and not V3X and getattr(V3W, "PROPMAT", False):
    # v5a (2026-12-17): death keeps the pavise off the floor AND off the fallen body; authored strikes on 0.4 of the clip
    if "death" in actions:
        V3DROP = V3W.death_drop(tgt, body, actions["death"], SEG, log, actions=actions)
V3CHECK = V3W.measure(tgt, body, actions, SEG, "hand.R", "forearm.L", log) if V3 else None
if V3 and "V3DROP" in globals():
    # measure() tests the shield in the FOREARM's frame; in death the pavise has left the arm, so its death numbers are
    # replaced by death_drop's check on the posed mesh
    V3CHECK["death"]["_pavise_drop"] = V3DROP
    for _k in ("shield_to_body_clearance_min_cm", "body_verts_inside_shield_max"):
        V3CHECK["death"].pop(_k, None)
if V3:
    V3CHECK["_carry"] = V3CARRY; V3CHECK["_death_weapons"] = V3DEATH
    json.dump(V3CHECK, open(os.path.join(OUT, "v3_checks.json"), "w"), indent=1, default=float)
# every role action pushed to its own NLA track so the exporter writes each as a named animation
tgt.animation_data_create()
for role, act in actions.items():
    act.name = role
    tr = tgt.animation_data.nla_tracks.new(); tr.name = role
    st = tr.strips.new(role, int(act.frame_range[0]), act)
    try:  # Blender 5 slotted actions: a strip animates nothing until its slot is set
        if act.slots:
            st.action_slot = act.slots[0]
    except AttributeError:
        pass
tgt.animation_data.action = None
out = os.path.join(OUT, f"{FID}_raw.glb")
# style fit: at the game camera the Meshy albedo's whites blew out under the char light (body read as a pale blob next
# to the old models' mid-value paint). Grade the body texture: highlights rolled off, saturation +20 % (sRGB values)
# v4: the rich painted 4K texture is NOT graded (owner 2026-12-16: the +20 % saturation read pink in game)
TEX_GRADE = os.environ.get("TEX_GRADE", "0" if V4 else "1") == "1"
if TEX_GRADE:
    for m in body.data.materials:
        if not m or not m.use_nodes:
            continue
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links):
                im = n.image
                px = np.empty(len(im.pixels), dtype=np.float32); im.pixels.foreach_get(px)
                px = px.reshape(-1, 4); c = px[:, :3]
                g = c.mean(axis=1, keepdims=True)
                c = np.clip(g + 1.2 * (c - g), 0, 1)
                c = np.where(c > 0.65, 0.65 + (c - 0.65) * 0.55, c)      # soft shoulder: 1.0 -> 0.84
                px[:, :3] = c
                im.pixels.foreach_set(px.ravel()); im.update(); im.pack()
                log("texture graded:", im.name, im.size[:])
# style fit: the old models' body is roughness 1 / metal 0 (matte painted look under the game's char light); Meshy
# exports 0.8 with a soft specular highlight that read as plastic
for m in body.data.materials:
    if not m or not m.use_nodes:
        continue
    if m.name == "accent":
        continue
    for bs in [n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"]:
        for k, v in (("Roughness", 1.0), ("Metallic", 0.0)):
            for l in list(bs.inputs[k].links):
                m.node_tree.links.remove(l)
            bs.inputs[k].default_value = v
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=True,
                          export_animation_mode="NLA_TRACKS", export_optimize_animation_size=True,
                          export_force_sampling=True, export_frame_range=False, export_yup=True,
                          export_apply=False, export_skins=True, export_def_bones=False,
                          export_image_format="AUTO", export_materials="EXPORT")
json.dump({"fighter": FID, "grips": {k: v[0] for k, v in grips.items()},
           "clips": {r: s for r, s in CLIPS.items()}, "props": [p[0].name for p in props],
           "sockets_added": list(sockets_extra), "posed_weapon_direction": posed, "run_fit": RUN_FIT, "ground_before_cm": GROUND_FIX}, open(os.path.join(OUT, "grip.json"), "w"), indent=1)
log("exported", out, os.path.getsize(out))
