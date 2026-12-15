"""Build the shared gladiator moveset: assets/cast/clips/<name>.glb + manifest.json.

Run (Blender 5.1, headless):
  "C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe" --background ^
      --python tools/cast/build_clips.py -- [clip-name ...] [--force]

No names = every clip in CLIPS. A clip is skipped when its GLB is newer than its source
FBX and this script (resumable); its manifest entry is kept from the previous run's
cache (_work/clips/<name>.json). --force rebuilds.

WHAT A CLIP FILE IS (see README.md, "Clips"):
  * armature-only GLB: node "Armature" (identity) -> the 65 Mixamo bones, rest TRS of
    the X Bot (metres, glTF +Y up, the fighter faces +Z). No mesh, no skin.
  * one animation, 30 fps, LINEAR:
      - a rotation track for EVERY bone (int16-normalised quaternions; bones that do
        not move get a 2-key track), absolute local rotations exactly as three.js
        stores them in bone.quaternion;
      - a translation track on mixamorig:Hips ONLY, in metres for the X Bot
        (hips_ref_height_m); the runtime scales it by body_hips / hips_ref_height_m;
      - no scale tracks, no other translation tracks.
  * ground travel removed (vertical hips motion kept) and stored in the manifest as
    root_motion (x,z per frame, fighter's starting frame); turn clips also have their
    hips yaw removed and stored as root_yaw.
  * loops close exactly (last key == first key); one-shots end on their real last pose.

WHY ROTATIONS COPY ACROSS BODIES: every body is a Mixamo auto-rig whose joint frames
follow the bone direction, like the X Bot's. Measured (tools/cast/README.md): copying the
X Bot's local rotations onto murmillo / secutor / minotaur reproduces the X Bot's limb
directions to 0.0 deg on every arm, leg and spine segment; only finger-root offsets
inside the palm differ (7-23 deg, the auto-rigger's joint placement).
"""
import bpy, sys, os, json, math, struct, time
from pathlib import Path
from mathutils import Matrix, Vector, Quaternion

HERE = Path(__file__).resolve().parent
GAME = HERE.parent.parent
OUT = GAME / "assets" / "cast" / "clips"
WORK = HERE / "_work" / "clips"
ROOT = Path(r"F:\games\forgeflow-games-assets\_downloaded\mixamo\animations")
P = "mixamorig:"
FPS = 30
BLADE = 0.8          # blade length used for the strike-tip measurement (m)
HIPS_REF = None      # set from the X Bot rest at run time

SS, PSS, GS, AX = "Sword_and_Shield_Pack", "Pro_Sword_and_Shield_Pack", "Great_Sword_Pack", "Pro_Melee_Axe_Pack"
INJ, ADV = "Male_Injured_Pack", "Action_Adventure_Pack"

# weapon classes (manifest vocabulary)
C_SS = ["sword_shield", "curved_shield", "spear_shield"]          # gladius/sica/hasta + scutum/parmula
C_GS = ["trident_net", "boss_greatblade"]                           # two hands on one weapon
C_AX = ["onehand_heavy", "arm_blade", "dual_swords", "rudis"]       # one weapon, no shield
C_ALL = C_SS + C_GS + C_AX

# The sim weapon each class is fielded with (runtime/data/roster.js + weapons.js ARMATURAE,
# read-only): used only for the start-offset field below. Same table as proof.mjs CLASS.
CLASS_WEAPON = {"sword_shield": "gladius", "curved_shield": "sica", "spear_shield": "hasta",
                "trident_net": "trident", "boss_greatblade": "spatha", "onehand_heavy": "gladius",
                "arm_blade": "sica", "dual_swords": "dimachaerus", "rudis": "rudis"}
SIM_HZ = 60          # sim tick (runtime/boot.js FIXED_DT)
MAX_RATE = 1.5       # fastest wind-up playback that still reads as a swing (proof lane)
CONE_DEG = 35.5      # sim hit cone half-angle (combat.js arc 0.62 rad)
REACH_DEG = 15.0     # reach_t: the tip must be within this of dead ahead (a man's flank at ~1.4 m)
# name: (pack, file, action, classes, opts)
#   opts: loop (bool), strike ("R" | "L" | "RF" | "LF" | None), yaw (extract turn), trim (s0, s1),
#         reject (str: measured reason the clip is NOT a blow in front of the body -- the GLB is
#         still built and listed in manifest.clips, but it is left out of by_class)
CLIPS = {
    # ---------------- sword + shield family --------------------------------------
    "ss_guard_idle":        (SS, "sword and shield idle (4)", "guard_idle", C_SS, dict(loop=True)),
    "ss_idle_relaxed":      (SS, "sword and shield idle", "idle_relaxed", C_SS, dict(loop=True)),
    "ss_taunt_flourish":    (SS, "sword and shield idle (2)", "taunt", C_SS, dict(loop=False)),
    "ss_walk_fwd":          (SS, "sword and shield walk", "walk_fwd", C_SS, dict(loop=True)),
    "ss_walk_back":         (SS, "sword and shield walk (2)", "walk_back", C_SS, dict(loop=True)),
    "ss_strafe_left":       (SS, "sword and shield strafe (2)", "strafe_left", C_SS, dict(loop=True)),
    "ss_strafe_right":      (SS, "sword and shield strafe", "strafe_right", C_SS, dict(loop=True)),
    "ss_strafe_left_fast":  (SS, "sword and shield strafe (3)", "strafe_left_fast", C_SS, dict(loop=True)),
    "ss_strafe_right_fast": (SS, "sword and shield strafe (4)", "strafe_right_fast", C_SS, dict(loop=True)),
    "ss_run_fwd":           (SS, "sword and shield run", "run_fwd", C_SS, dict(loop=True)),
    "ss_run_back":          (SS, "sword and shield run (2)", "run_back", C_SS, dict(loop=True)),
    "ss_turn_right":        (SS, "sword and shield turn", "turn_right", C_SS, dict(yaw=True)),     # measured hips yaw -93.6 deg
    "ss_turn_left":         (SS, "sword and shield turn (2)", "turn_left", C_SS, dict(yaw=True)),  # measured hips yaw +99.3 deg
    "ss_turn_180":          (SS, "sword and shield 180 turn", "turn_180", C_SS, dict(yaw=True)),
    "ss_attack_r2l":        (SS, "sword and shield slash", "attack_cut_r2l", C_SS, dict(strike="R")),
    # "attack (4)" rejected: traced, its blade tip never passes 0.6 m in front -- the sword
    # is raised over the head and lowered, no cut. slash (3) is the only in-place L->R cut.
    "ss_attack_l2r":        (SS, "sword and shield slash (3)", "attack_cut_l2r_rising", C_SS, dict(strike="R")),
    "ss_attack_overhead":   (SS, "sword and shield slash (4)", "attack_overhead", C_SS, dict(strike="R")),
    "ss_attack_lunge":      (SS, "sword and shield attack (3)", "attack_lunge", C_SS, dict(strike="R")),
    "ss_attack_lunge_l2r":  (SS, "sword and shield attack (2)", "attack_lunge_l2r", C_SS, dict(strike="R")),
    "ss_attack_combo":      (SS, "sword and shield slash (2)", "attack_heavy_combo", C_SS, dict(strike="R")),
    "ss_attack_leap":       (SS, "sword and shield attack", "attack_heavy_leap", C_SS, dict(strike="R")),
    "ss_kick":              (SS, "sword and shield kick", "kick", C_SS, dict(strike="RF")),
    "ss_block_raise":       (SS, "sword and shield block", "block_raise", C_SS, dict()),
    "ss_block_hold":        (SS, "sword and shield block idle", "block_hold", C_SS, dict(loop=True)),
    "ss_block_lower":       (SS, "sword and shield block (2)", "block_lower", C_SS, dict()),
    "ss_block_hit":         (SS, "sword and shield impact", "block_hit", C_SS, dict()),
    "ss_hit_light":         (SS, "sword and shield impact (2)", "hit_light", C_SS, dict()),
    "ss_hit_heavy":         (SS, "sword and shield impact (3)", "hit_heavy", C_SS, dict()),
    "ss_death_back":        (SS, "sword and shield death", "death_back", C_SS + C_AX, dict()),
    "ss_death_fwd":         (SS, "sword and shield death (2)", "death_fwd", C_SS + C_AX, dict()),
    "ss_power_up":          (SS, "sword and shield power up", "power_up", C_SS, dict()),
    "ss_draw_sword":        (PSS, "draw sword 2", "draw_weapon", C_SS, dict()),
    # ---------------- two-handed family ------------------------------------------
    "gs_guard_idle":        (GS, "great sword idle", "guard_idle", C_GS, dict(loop=True)),
    "gs_idle_relaxed":      (GS, "great sword idle (3)", "idle_relaxed", C_GS, dict(loop=True)),
    "gs_walk_fwd":          (GS, "great sword walk", "walk_fwd", C_GS, dict(loop=True)),
    "gs_walk_back":         (GS, "great sword walk (2)", "walk_back", C_GS, dict(loop=True)),
    "gs_strafe_left":       (GS, "great sword strafe", "strafe_left", C_GS, dict(loop=True)),
    "gs_strafe_right":      (GS, "great sword strafe (2)", "strafe_right", C_GS, dict(loop=True)),
    "gs_strafe_left_fast":  (GS, "great sword strafe (3)", "strafe_left_fast", C_GS, dict(loop=True)),
    "gs_strafe_right_fast": (GS, "great sword strafe (4)", "strafe_right_fast", C_GS, dict(loop=True)),
    "gs_run_fwd":           (GS, "great sword run (2)", "run_fwd", C_GS, dict(loop=True)),
    "gs_run_back":          (GS, "great sword run", "run_back", C_GS, dict(loop=True)),
    "gs_turn_right":        (GS, "great sword turn", "turn_right", C_GS, dict(yaw=True)),      # measured hips yaw -98.2 deg
    "gs_turn_left":         (GS, "great sword turn (2)", "turn_left", C_GS, dict(yaw=True)),   # measured hips yaw +86.4 deg
    "gs_turn_180":          (GS, "great sword 180 turn", "turn_180", C_GS, dict(yaw=True)),
    "gs_attack_r2l":        (GS, "great sword slash", "attack_cut_r2l", C_GS, dict(strike="R")),
    "gs_attack_l2r":        (GS, "great sword slash (3)", "attack_cut_l2r", C_GS, dict(strike="R")),
    # Rejected as an attack (lane "prove", proof.json; re-measured here as strike.cone_*): the
    # blade is overhead / behind at strike_t and only passes in front at 1.43-1.53 s at 3-10 m/s.
    "gs_attack_overhead":   (GS, "great sword slash (4)", "attack_overhead", C_GS, dict(strike="L", strike_pick="last",
                             reject="blade overhead/behind at the strike; in front only at 1.43-1.53 s and slowly (3-10 m/s), proof.json")),
    "gs_attack_spin":       (GS, "great sword high spin attack", "attack_heavy_spin", C_GS, dict(strike="R")),
    "gs_attack_leap":       (GS, "great sword jump attack", "attack_heavy_leap", C_GS, dict(strike="R")),
    "gs_attack_combo":      (GS, "great sword slash (2)", "attack_heavy_combo", C_GS, dict(strike="R")),
    "gs_kick":              (GS, "great sword kick", "kick", C_GS, dict(strike="RF")),
    "gs_block_raise":       (GS, "great sword blocking", "block_raise", C_GS, dict()),
    "gs_block_hold":        (GS, "great sword blocking (2)", "block_hold", C_GS, dict(loop=True)),
    "gs_block_lower":       (GS, "great sword blocking (3)", "block_lower", C_GS, dict()),
    "gs_block_hit":         (GS, "great sword impact", "block_hit", C_GS, dict()),
    "gs_hit_gut":           (GS, "great sword impact (2)", "hit_heavy", C_GS, dict()),
    "gs_hit_head":          (GS, "great sword impact (3)", "hit_light", C_GS, dict()),
    "gs_death_back":        (GS, "two handed sword death", "death_back", C_GS, dict()),
    "gs_death_fwd":         (GS, "two handed sword death (2)", "death_fwd", C_GS, dict()),
    "gs_power_up":          (GS, "great sword power up", "power_up", C_GS, dict()),
    # ---------------- one weapon, no shield ---------------------------------------
    "ax_guard_idle":        (AX, "standing idle", "guard_idle", C_AX, dict(loop=True)),
    "ax_walk_fwd":          (AX, "standing walk forward", "walk_fwd", C_AX, dict(loop=True)),
    "ax_walk_back":         (AX, "standing walk back", "walk_back", C_AX, dict(loop=True)),
    "ax_strafe_left":       (AX, "standing walk left", "strafe_left", C_AX, dict(loop=True)),
    "ax_strafe_right":      (AX, "standing walk right", "strafe_right", C_AX, dict(loop=True)),
    "ax_run_fwd":           (AX, "standing run forward", "run_fwd", C_AX, dict(loop=True)),
    "ax_run_back":          (AX, "standing run back", "run_back", C_AX, dict(loop=True)),
    "ax_turn_left":         (AX, "standing turn left 90", "turn_left", C_AX, dict(yaw=True)),
    "ax_turn_right":        (AX, "standing turn right 90", "turn_right", C_AX, dict(yaw=True)),
    "ax_attack_horizontal": (AX, "standing melee attack horizontal", "attack_cut_horizontal", C_AX, dict(strike="R")),
    "ax_attack_backhand":   (AX, "standing melee attack backhand", "attack_cut_backhand", C_AX, dict(strike="R")),
    "ax_attack_downward":   (AX, "standing melee attack downward", "attack_overhead", C_AX, dict(strike="R")),
    "ax_attack_spin_high":  (AX, "standing melee attack 360 high", "attack_heavy_spin", C_AX, dict(strike="R")),
    "ax_attack_spin_low":   (AX, "standing melee attack 360 low", "attack_heavy_spin_low", C_AX, dict(strike="R")),
    "ax_combo_1":           (AX, "standing melee combo attack ver. 1", "attack_combo", C_AX, dict(strike="R")),
    "ax_combo_2":           (AX, "standing melee combo attack ver. 2", "attack_combo", C_AX, dict(strike="R")),
    "ax_combo_3":           (AX, "standing melee combo attack ver. 3", "attack_combo", C_AX, dict(strike="R")),
    "ax_kick_front":        (AX, "standing melee attack kick ver. 1", "kick", C_AX, dict(strike="RF")),
    "ax_kick_side":         (AX, "standing melee attack kick ver. 2", "kick", C_AX, dict(strike="RF")),
    "ax_block_hold":        (AX, "standing block idle", "block_hold", C_AX, dict(loop=True)),
    "ax_block_hit":         (AX, "standing block react large", "block_hit", C_AX, dict()),
    # ---------------- shared (any class) ------------------------------------------
    "hit_from_left":        (AX, "standing react large from left", "hit_from_left", C_ALL, dict()),
    "hit_from_right":       (AX, "standing react large from right", "hit_from_right", C_ALL, dict()),
    "hit_gut":              (AX, "standing react large gut", "hit_heavy", C_ALL, dict()),
    "taunt_battlecry":      (AX, "standing taunt battlecry", "taunt", C_ALL, dict()),
    "taunt_chest_thump":    (AX, "standing taunt chest thump", "taunt", C_ALL, dict()),
    "injured_idle":         (INJ, "injured idle", "injured_idle", C_ALL, dict(loop=True)),
    "injured_walk":         (INJ, "injured walk", "injured_walk", C_ALL, dict(loop=True)),
    "injured_walk_back":    (INJ, "injured walk backwards", "injured_walk_back", C_ALL, dict(loop=True)),
    "injured_stumble":      (INJ, "injured stumble idle", "stagger_long", C_ALL, dict(loop=True)),
    "roll_fwd":             (ADV, "falling to roll", "dodge_roll_fwd", C_ALL, dict(trim=(0.30, None))),
}

LOOP_BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm", "LeftHand",
              "RightArm", "RightForeArm", "RightHand", "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"]

# Blender Z-up -> glTF Y-up: (x, y, z) -> (x, z, -y)
C_ROT = Quaternion((1, 0, 0), -math.pi / 2)


def cv(v):
    return Vector((v.x, v.z, -v.y))


def log(*a):
    print("[clips]", " ".join(str(x) for x in a), flush=True)


# ---------------------------------------------------------------------------
# sampling
# ---------------------------------------------------------------------------

def sample(name, pack, fname, opts):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src = ROOT / pack / (fname + ".fbx")
    bpy.ops.import_scene.fbx(filepath=str(src))
    sc = bpy.context.scene
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    act = arm.animation_data.action
    f0, f1 = act.frame_range
    sfps = sc.render.fps / sc.render.fps_base
    t0 = 0.0
    t1 = (f1 - f0) / sfps
    if opts.get("trim"):
        a, b = opts["trim"]
        t0 = a if a is not None else t0
        t1 = b if b is not None else t1
    n = int(round((t1 - t0) * FPS)) + 1
    bones = [b for b in arm.data.bones]
    names = [b.name for b in bones]
    parent = {b.name: (b.parent.name if b.parent else None) for b in bones}
    mw = arm.matrix_world

    def world_of(mat):
        m = mw @ mat
        loc = m.to_translation()
        rot = m.to_3x3().normalized().to_quaternion()
        return C_ROT @ rot, cv(loc)

    # rest (glTF world) of every bone
    rest_w = {b.name: world_of(b.matrix_local) for b in bones}
    frames = []
    extra = {"tipR": [], "tipL": [], "RF": [], "LF": [], "hipsB": [], "fwdB": None}
    for k in range(n):
        t = t0 + k / FPS
        fr = f0 + t * sfps
        fi = int(math.floor(fr))
        sc.frame_set(fi, subframe=fr - fi)
        W = {nm: world_of(arm.pose.bones[nm].matrix) for nm in names}
        frames.append(W)
        pb = arm.pose.bones
        for side, key in (("Right", "tipR"), ("Left", "tipL")):
            h = mw @ pb[P + side + "Hand"].head
            i1 = mw @ pb[P + side + "HandIndex1"].head
            p1 = mw @ pb[P + side + "HandPinky1"].head
            m1 = mw @ pb[P + side + "HandMiddle1"].head
            extra[key].append(cv((h + m1) * 0.5 + (i1 - p1).normalized() * BLADE))
        extra["RF"].append(cv(mw @ pb[P + "RightToeBase"].head))
        extra["LF"].append(cv(mw @ pb[P + "LeftToeBase"].head))
        extra["hipsB"].append(cv(mw @ pb[P + "Hips"].head))
    toe_rest = {s: (mw @ arm.data.bones[P + s + "ToeBase"].head_local).z for s in ("Left", "Right")}
    return dict(names=names, parent=parent, rest_w=rest_w, frames=frames, n=n, extra=extra,
                src=str(src), src_fps=sfps, src_frames=int(f1 - f0 + 1), trim=[t0, t1], toe_rest=toe_rest)


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def to_local(names, parent, W):
    """glTF-world (rot, pos) per bone -> local (rot, pos) relative to the parent bone."""
    L = {}
    for nm in names:
        r, p = W[nm]
        pn = parent[nm]
        if pn is None:
            L[nm] = (r.copy(), p.copy())
        else:
            pr, pp = W[pn]
            inv = pr.inverted()
            L[nm] = (inv @ r, inv @ (p - pp))
    return L


def yaw_of(q):
    # The hips' LATERAL axis, not its forward axis: a lunge or a fall pitches the
    # hips forward until "forward" points at the ground and its heading is noise
    # (that read -397 deg on a lunge). The lateral axis stays near-horizontal.
    s = q @ Vector((1, 0, 0))
    return math.atan2(-s.z, s.x)


def gauss_smooth(vals, sigma_frames):
    n = len(vals)
    if sigma_frames <= 0 or n < 3:
        return list(vals)
    r = int(3 * sigma_frames)
    w = [math.exp(-0.5 * (i / sigma_frames) ** 2) for i in range(-r, r + 1)]
    out = []
    for i in range(n):
        acc, ws = 0.0, 0.0
        for j, wj in zip(range(i - r, i + r + 1), w):
            jj = min(n - 1, max(0, j))      # clamp: hold the end values
            acc += vals[jj] * wj
            ws += wj
        out.append(acc / ws)
    return out


def pin_ends(raw, smooth):
    """Smoothed trend that starts and ends EXACTLY on the raw values: the clamped
    Gaussian lags at the ends (a turn that is still turning on its last frame read
    -88 deg of a measured -94), leaving that lag in the clip as a residual twist."""
    n = len(raw)
    a0, a1 = raw[0] - smooth[0], raw[-1] - smooth[-1]
    return [s + a0 + (a1 - a0) * k / max(1, n - 1) for k, s in enumerate(smooth)]


def unwrap(a):
    out = [a[0]]
    for x in a[1:]:
        d = x - out[-1]
        while d > math.pi:
            d -= 2 * math.pi
        while d < -math.pi:
            d += 2 * math.pi
        out.append(out[-1] + d)
    return out


def qangle(a, b):
    d = abs(a.dot(b))
    return math.degrees(2 * math.acos(min(1.0, d)))


# ---------------------------------------------------------------------------
# measurements on the source motion (world space, before in-place)
# ---------------------------------------------------------------------------

def strike_info(S, limb, pick=None):
    ex, n = S["extra"], S["n"]
    hips = ex["hipsB"]
    pts = {"R": ex["tipR"], "L": ex["tipL"], "RF": ex["RF"], "LF": ex["LF"]}[limb]
    # the fighter's frame: every Mixamo clip starts facing +Z (glTF); a bladed guard
    # turns the HIPS sideways, so the hips yaw is not the facing -- use the clip axes.
    fwd = Vector((0, 0, 1))
    left = Vector((1, 0, 0))
    rel = [p - h for p, h in zip(pts, hips)]
    sp = [0.0] + [((rel[i] - rel[i - 1]).length * FPS) for i in range(1, n)]
    sp = gauss_smooth(sp, 0.7)
    reach = [r.dot(fwd) for r in rel]
    mreach = max(reach)
    # a blow lands IN FRONT of the fighter: the tip must be at least 0.35 m ahead of
    # the hips (a wind-up whips the tip behind the back faster than the cut itself)
    ok = [reach[i] >= 0.35 for i in range(n)] if limb in ("R", "L") else [True] * n
    okd = [i for i in range(n) if ok[i]]
    if not okd:
        return None
    best = max(okd, key=lambda i: sp[i])        # fastest moment with the tip in front
    cand = [i for i in range(1, n - 1) if ok[i] and sp[i] >= sp[i - 1] and sp[i] >= sp[i + 1]]
    if best not in cand:
        cand.append(best)
    events = []
    for i in sorted(cand, key=lambda i: -sp[i]):
        if sp[i] < 0.6 * sp[best]:
            break
        if all(abs(i - j) / FPS >= 0.3 for j in events):
            events.append(i)
    events.sort()
    if pick == "last":                           # e.g. a sweep that sets up the real blow
        best = events[-1]
    thr = 0.3 * sp[best]
    w = best
    while w > 0 and sp[w] > thr:
        w -= 1
    r = best
    while r < n - 1 and sp[r] > thr:
        r += 1

    def ev(i):
        v = rel[min(n - 1, i + 1)] - rel[max(0, i - 1)]
        v = v.normalized() if v.length > 1e-6 else v
        return {"t": round(i / FPS, 3), "speed_mps": round(sp[i], 1),
                "tip_fwd_left_up_m": [round(rel[i].dot(fwd), 2), round(rel[i].dot(left), 2), round(rel[i].y, 2)],
                "tip_dir_fwd_left_up": [round(v.dot(fwd), 2), round(v.dot(left), 2), round(v.y, 2)]}
    return {"limb": limb, "strike_t": round(best / FPS, 3), "windup_end_t": round(w / FPS, 3),
            "recovery_start_t": round(r / FPS, 3), "strikes": [ev(i) for i in events],
            "max_fwd_reach_m": round(mreach, 2)}


_WEAPONS = None


def sim_windups():
    """weapon id -> sim wind-up (s), read-only from runtime/data/weapons.js (as proof.mjs does)."""
    global _WEAPONS
    if _WEAPONS is None:
        import re
        src = (GAME / "runtime" / "data" / "weapons.js").read_text(encoding="utf-8")
        _WEAPONS = {}
        for wid in sorted(set(CLASS_WEAPON.values())):
            m = re.search(r"\n  %s: \{[\s\S]*?windup: ([\d.]+)," % wid, src)
            if m:
                _WEAPONS[wid] = float(m.group(1))
    return _WEAPONS


def damage_tick_s(windup):
    """The sim resolves a blow ceil(windup/dt)+1 ticks after the wind-up edge (view/bout.js)."""
    return (math.ceil(windup * SIM_HZ - 1e-9) + 1) / SIM_HZ


def strike_extras(S, st, limb, dx, dz, classes):
    """The blade-in-front moment and what the move table needs around it (added 2026-11-30, lane
    "moves"). Measured as the bench does it (viewer.js measure() -> proof.json cone_t), but on the
    X Bot with the analytic tip, in the shipped in-place clip (ground travel removed, fighter origin
    at 0); bearing of the tip from the origin, + = his left.
      cone_t     inside [windup_end_t - 0.15, recovery_start_t + 0.15], the frame whose tip (>= 0.35 m
                 ahead of the origin) is closest to dead ahead: the frame the sim's damage tick
                 should meet. Kicks (foot limbs): the frame of the toe's furthest reach ahead.
      reach_t    the damage frame for the move table: the tip's furthest reach ahead among frames
                 within 15 deg of dead ahead that are still cutting (>= 50 % of the fastest in-front
                 tip speed) or at the lock-out (>= 97 % of the window's furthest reach: thrusts, kicks).
      in_front   |cone bearing| <= the sim cone (35.5 deg) AND reach_t exists: a blow in front.
      side       direction the tip travels relative to the hips across the damage frame (+-2 frames):
                 r2l / l2r (toward his left / right), overhead (down), straight (forward).
    Combos also get cone_t / side per strikes[] event (window: halfway to the neighbour events)."""
    ex, n = S["extra"], S["n"]
    pts = {"R": ex["tipR"], "L": ex["tipL"], "RF": ex["RF"], "LF": ex["LF"]}[limb]
    hips = ex["hipsB"]
    ip = [Vector((p.x - dx[k], p.y, p.z - dz[k])) for k, p in enumerate(pts)]
    rel = [p - h for p, h in zip(pts, hips)]
    spd = [0.0] + [(ip[i] - ip[i - 1]).length * FPS for i in range(1, n)]
    vmax = max([spd[i] for i in range(n) if ip[i].z >= 0.35] or [0.0])

    foot = limb in ("RF", "LF")

    def cone_in(t0, t1):
        # blade: tip closest to dead ahead. foot: a kick lands at full extension, where the foot
        # is nearly still, so its damage frame is the toe's furthest reach ahead (no speed rule).
        best = None
        for k in range(max(1, int(round(t0 * FPS))), min(n - 1, int(round(t1 * FPS))) + 1):
            if ip[k].z < 0.35:
                continue
            b = math.degrees(math.atan2(ip[k].x, ip[k].z))
            score = -ip[k].z if foot else abs(b)
            if best is None or score < best[2]:
                best = (k, b, score)
        if best is None:
            return {"cone_t": None, "in_front": False}
        k, b, _ = best
        v = (ip[min(n - 1, k + 1)] - ip[max(0, k - 1)]).length * (FPS / 2)
        return {"cone_t": round(k / FPS, 3), "cone_bearing_deg": round(b, 1),
                "cone_tip_fwd_left_up_m": [round(ip[k].z, 2), round(ip[k].x, 2), round(ip[k].y, 2)],
                "cone_speed_mps": round(v, 1),
                "in_front": abs(b) <= CONE_DEG and (foot or v >= 0.5 * vmax)}

    def side_at(t):
        k = int(round(t * FPS))
        v = rel[min(n - 1, k + 2)] - rel[max(0, k - 2)]
        fwd, left, up = v.z, v.x, v.y
        if limb in ("RF", "LF"):
            side = "straight"
        elif abs(left) >= max(-up, fwd):
            side = "r2l" if left > 0 else "l2r"
        elif -up >= fwd:
            side = "overhead"
        else:
            side = "straight"
        L = max(1e-6, v.length)
        return side, [round(fwd / L, 2), round(left / L, 2), round(up / L, 2)]

    def reach_in(t0, t1):
        # the blade's furthest reach toward a man standing dead ahead: max tip distance ahead among
        # frames within REACH_DEG of dead ahead and still cutting (>= 50 % of the fastest in-front
        # speed). An overhead's whole arc is "ahead", so closest-to-ahead (cone_t) can pick the top
        # of the arc; this picks the arm at full extension. Kicks: the same as cone_t.
        # A thrust (like a kick) lands at its LOCK-OUT, where the point is nearly still: frames within
        # 3 % of the window's furthest reach qualify without the speed rule.
        ks = range(max(1, int(round(t0 * FPS))), min(n - 1, int(round(t1 * FPS))) + 1)
        zmax = max([ip[k].z for k in ks] or [0.0])
        best = None
        for k in ks:
            p = ip[k]
            if p.z < 0.35:
                continue
            b = math.degrees(math.atan2(p.x, p.z))
            v = (ip[min(n - 1, k + 1)] - ip[max(0, k - 1)]).length * (FPS / 2)
            if abs(b) > REACH_DEG or (not foot and v < 0.5 * vmax and p.z < 0.97 * zmax):
                continue
            if best is None or p.z > best[1]:
                best = (k, p.z, b, v)
        if best is None:
            return {"reach_t": None}
        k, z, b, v = best
        return {"reach_t": round(k / FPS, 3), "reach_fwd_m": round(z, 2), "reach_bearing_deg": round(b, 1),
                "reach_tip_up_m": round(ip[k].y, 2), "reach_speed_mps": round(v, 1), "reach_lockout": v < 0.5 * vmax}

    at = lambda t: [round(dx[min(n - 1, int(round(t * FPS)))], 3), round(dz[min(n - 1, int(round(t * FPS)))], 3)]
    out = cone_in(st["windup_end_t"] - 0.15, st["recovery_start_t"] + 0.15)
    out.update(reach_in(st["windup_end_t"] - 0.15, st["recovery_start_t"] + 0.15))
    out["in_front"] = bool(out.get("cone_bearing_deg") is not None and abs(out["cone_bearing_deg"]) <= CONE_DEG
                           and out.get("reach_t") is not None)
    if out.get("reach_t") is not None:
        out["travel_at_reach_m"] = at(out["reach_t"])
    out["tip_speed_max_in_front_mps"] = round(vmax, 1)
    out["side"], out["side_dir_fwd_left_up"] = side_at(out["cone_t"] if out["cone_t"] is not None else st["strike_t"])
    out["travel_at_strike_m"] = at(st["strike_t"])
    if out["cone_t"] is not None:
        out["travel_at_cone_m"] = at(out["cone_t"])
        W = sim_windups()
        offs = {}
        for cl in classes:
            wid = CLASS_WEAPON.get(cl)
            if wid in W and wid not in offs:
                offs[wid] = round(max(0.0, out["cone_t"] - MAX_RATE * damage_tick_s(W[wid])), 3)
        out["start_offset_1p5x_s"] = offs
    out["travel_end_m"] = at((n - 1) / FPS)
    evs = st["strikes"]
    if len(evs) > 1:
        ts = [e["t"] for e in evs]
        per = []
        for i, t in enumerate(ts):
            lo = (ts[i - 1] + t) / 2 if i else max(0.0, t - 0.3)
            hi = (ts[i + 1] + t) / 2 if i + 1 < len(ts) else min((n - 1) / FPS, t + 0.3)
            c = cone_in(lo, hi)
            c.update(reach_in(lo, hi))
            c["in_front"] = bool(c.get("cone_bearing_deg") is not None and abs(c["cone_bearing_deg"]) <= CONE_DEG
                                 and c.get("reach_t") is not None)
            if c.get("reach_t") is not None:
                c["travel_at_reach_m"] = at(c["reach_t"])
            c["side"], _ = side_at(c["cone_t"] if c["cone_t"] is not None else t)
            if c["cone_t"] is not None:
                c["travel_at_cone_m"] = at(c["cone_t"])
            per.append(c)
        out["strike_cones"] = per
    return out


def foot_contacts(plants, seconds, loop):
    """Foot-contact EVENTS from the plant windows: land = a plant window opens (not at t=0),
    lift = it closes (not at the clip end). In a loop a window touching both ends is one contact
    across the seam, so neither of its ends is an event."""
    eps = 1.0 / FPS + 1e-6
    out = {}
    for side, wins in plants.items():
        land, lift = [], []
        for a, b in wins:
            if a > eps:
                land.append(a)
            if b < seconds - eps:
                lift.append(b)
        out[side] = {"land": land, "lift": lift,
                     "planted_whole_clip": len(wins) == 1 and wins[0][0] <= eps and wins[0][1] >= seconds - eps}
    out["loop_seam_merged"] = bool(loop)
    return out


def foot_plants(S):
    ex, n = S["extra"], S["n"]
    out = {}
    for side, key in (("left", "LF"), ("right", "RF")):
        pts = ex[key]
        rest_h = S["toe_rest"]["Left" if side == "left" else "Right"]
        plant = []
        for i in range(n):
            j0, j1 = max(0, i - 1), min(n - 1, i + 1)
            v = (pts[j1] - pts[j0]) * (FPS / max(1, j1 - j0))
            hv = math.hypot(v.x, v.z)
            plant.append(pts[i].y - rest_h < 0.04 and hv < 0.35)
        iv, s = [], None
        for i, pl in enumerate(plant + [False]):
            if pl and s is None:
                s = i
            if not pl and s is not None:
                if (i - s) / FPS >= 0.1:
                    iv.append([round(s / FPS, 3), round((i - 1) / FPS, 3)])
                s = None
        out[side] = iv
    return out


# ---------------------------------------------------------------------------
# build one clip
# ---------------------------------------------------------------------------

def build(name, write=True):
    """write=False (--analyze): re-sample and re-measure only; the GLB on disk is not touched and
    its size is read back for the record."""
    pack, fname, action, classes, opts = CLIPS[name]
    S = sample(name, pack, fname, opts)
    names, parent, n = S["names"], S["parent"], S["n"]
    hips = P + "Hips"
    loop = bool(opts.get("loop"))

    # local tracks
    locs = [to_local(names, parent, W) for W in S["frames"]]
    hip_rot = [L[hips][0] for L in locs]
    hip_pos = [L[hips][1] for L in locs]

    # ROOT = Translate(travel(t)) * RotY(yaw(t)), both in the fighter's START frame.
    # The clip keeps  RootInverse * source : the game re-applies Root by moving and
    # turning the fighter, so  world = fighter * clip  reproduces the source exactly.

    # ---- ground travel (measured on the source hips) -------------------------
    xs = [p.x for p in hip_pos]
    zs = [p.z for p in hip_pos]
    if loop:
        tx = [xs[0] + (xs[-1] - xs[0]) * k / (n - 1) for k in range(n)]
        tz = [zs[0] + (zs[-1] - zs[0]) * k / (n - 1) for k in range(n)]
    else:
        tx = pin_ends(xs, gauss_smooth(xs, 0.12 * FPS))
        tz = pin_ends(zs, gauss_smooth(zs, 0.12 * FPS))
    dx = [x - tx[0] for x in tx]
    dz = [z - tz[0] for z in tz]
    peak = max(math.hypot(a, b) for a, b in zip(dx, dz))
    root_motion = None
    if peak > 0.10:
        for k in range(n):
            hip_pos[k] = Vector((hip_pos[k].x - dx[k], hip_pos[k].y, hip_pos[k].z - dz[k]))
        root_motion = [[round(a, 4), round(b, 4)] for a, b in zip(dx, dz)]

    # ---- root yaw (turn clips) --------------------------------------------
    yaws = unwrap([yaw_of(q) for q in hip_rot])
    yaw_total = yaws[-1] - yaws[0]
    root_yaw = None
    if opts.get("yaw"):
        ytr = pin_ends(yaws, gauss_smooth(yaws, 2.0))
        dy = [y - ytr[0] for y in ytr]
        for k in range(n):
            qy = Quaternion((0, 1, 0), -dy[k])
            hip_rot[k] = qy @ hip_rot[k]
            hip_pos[k] = qy @ hip_pos[k]
        root_yaw = [round(d, 4) for d in dy]

    # ---- assemble per-bone rotation tracks ---------------------------------
    rot = {nm: [L[nm][0] for L in locs] for nm in names}
    rot[hips] = hip_rot
    for nm in names:                      # hemisphere continuity
        tr = rot[nm]
        for k in range(1, n):
            if tr[k].dot(tr[k - 1]) < 0:
                tr[k] = -tr[k]
    pos = hip_pos

    # ---- loop closing -------------------------------------------------------
    loop_fix_deg = 0.0
    if loop:
        for nm in names:
            tr = rot[nm]
            D = tr[-1].inverted() @ tr[0]
            if D.w < 0:
                D = -D
            loop_fix_deg = max(loop_fix_deg, math.degrees(D.angle))
            I = Quaternion()
            for k in range(n):
                tr[k] = tr[k] @ I.slerp(D, k / (n - 1))
        dp = pos[0] - pos[-1]
        pos = [pos[k] + dp * (k / (n - 1)) for k in range(n)]
        for nm in names:
            rot[nm][-1] = rot[nm][0].copy()
        pos[-1] = pos[0].copy()

    # ---- measurements ---------------------------------------------------------
    first_last = max(qangle(rot[P + b][0], rot[P + b][-1]) for b in LOOP_BONES)
    strike = strike_info(S, opts["strike"], opts.get("strike_pick")) if opts.get("strike") else None
    if strike:
        zero = [0.0] * n
        strike.update(strike_extras(S, strike, opts["strike"], dx if root_motion else zero,
                                    dz if root_motion else zero, classes))
    plants = foot_plants(S)
    # lowest sole over time (from the source, unchanged by the in-place step)
    lows = [min(S["extra"]["LF"][k].y - S["toe_rest"]["Left"], S["extra"]["RF"][k].y - S["toe_rest"]["Right"]) for k in range(n)]
    hips_h = [p.y for p in pos]

    # ---- write GLB ----------------------------------------------------------
    out = OUT / f"{name}.glb"
    if write:
        write_glb(out, name, S, rot, pos, n)
    kb = out.stat().st_size / 1024
    rec = {
        "file": f"assets/cast/clips/{name}.glb",
        "action": action, "weapon_classes": classes,
        "seconds": round((n - 1) / FPS, 4), "fps": FPS, "frames": n, "loop": loop,
        "hips_ref_height_m": HIPS_REF,
        "hips_height_range_m": [round(min(hips_h), 3), round(max(hips_h), 3)],
        "root_motion": ({"applied": True, "hz": FPS, "xz_m": root_motion,
                         "total_m": [round(root_motion[-1][0], 3), round(root_motion[-1][1], 3)],
                         "peak_m": round(peak, 3)} if root_motion else {"applied": False, "peak_m": round(peak, 3)}),
        "root_yaw": ({"applied": True, "hz": FPS, "rad": root_yaw, "total_rad": root_yaw[-1]} if root_yaw else None),
        "hips_yaw_total_deg": round(math.degrees(yaw_total), 1),
        "strike": strike,
        "foot_plants": plants,
        "foot_contacts": foot_contacts(plants, round((n - 1) / FPS, 4), loop),
        "sole_low_min_m": round(min(lows), 3),
        "first_last_pose_delta_deg": round(first_last, 2),
        "loop_close_fix_deg": round(loop_fix_deg, 2),
        "kb": round(kb, 1),
        "source": {"pack": pack, "file": fname + ".fbx", "fps": S["src_fps"], "frames": S["src_frames"],
                   "trim_s": [round(S["trim"][0], 3), round(S["trim"][1], 3)]},
    }
    if opts.get("reject"):
        rec["rejected"] = opts["reject"]
    elif strike and not strike.get("in_front"):
        rec["rejected"] = ("measured: no frame in the swing window with the tip in the sim cone while still "
                           "cutting (strike.cone_*, in_front false)")
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / f"{name}.json").write_text(json.dumps(rec, indent=1))
    log(f"{name}: {n}f {rec['seconds']}s loop={loop} rm={'yes' if root_motion else 'no'}({peak:.2f}m) "
        f"yaw={rec['hips_yaw_total_deg']} strike={strike and strike['strike_t']} first/last={first_last:.1f}deg {kb:.0f}KB")
    return rec


# ---------------------------------------------------------------------------
# GLB writer (no exporter in the loop: every byte is what this script decided)
# ---------------------------------------------------------------------------

# Key reduction. Keys stay ON the 30 fps grid; a key is dropped only when LINEAR
# interpolation (three.js slerps quaternions) between its kept neighbours stays within
# tolerance at every dropped frame. First and last keys are always kept, so a clip's
# duration and its real last pose are untouched.
TOL_BODY_DEG = 0.25
TOL_FINGER_DEG = 0.6
TOL_HIPS_M = 0.002


def reduce_keys(vals, interp, err, tol):
    n = len(vals)
    if n <= 2:
        return list(range(n))
    keep = [0]
    a = 0
    j = 2
    while j < n:
        ok = True
        span = j - a
        for k in range(a + 1, j):
            if err(interp(vals[a], vals[j], (k - a) / span), vals[k]) > tol:
                ok = False
                break
        if not ok:
            keep.append(j - 1)
            a = j - 1
        j += 1
    keep.append(n - 1)
    return keep

def write_glb(path, name, S, rot, pos, n):
    names, parent, rest_w = S["names"], S["parent"], S["rest_w"]
    rest_l = to_local(names, parent, rest_w)
    idx = {nm: i + 1 for i, nm in enumerate(names)}           # node 0 = Armature
    nodes = [{"name": "Armature", "children": [idx[nm] for nm in names if parent[nm] is None]}]
    for nm in names:
        r, p = rest_l[nm]
        nd = {"name": nm, "rotation": [round(c, 7) for c in (r.x, r.y, r.z, r.w)],
              "translation": [round(c, 6) for c in (p.x, p.y, p.z)]}
        kids = [idx[c] for c in names if parent[c] == nm]
        if kids:
            nd["children"] = kids
        nodes.append(nd)

    # ONE bufferView holds every key; accessors address it by byteOffset (4-byte
    # aligned). 130 separate views were ~8 KB of JSON per clip for nothing.
    blob = bytearray()
    views, accs = [{"buffer": 0, "byteOffset": 0, "byteLength": 0}], []

    def add(data, ctype, count, typ, mn=None, mx=None, normalized=False):
        while len(blob) % 4:
            blob.append(0)
        off = len(blob)
        blob.extend(data)
        a = {"bufferView": 0, "byteOffset": off, "componentType": ctype, "count": count, "type": typ}
        if normalized:
            a["normalized"] = True
        if mn is not None:
            a["min"], a["max"] = mn, mx
        accs.append(a)
        return len(accs) - 1

    times = [k / FPS for k in range(n)]
    time_acc = {}

    def time_accessor(keep):
        key = tuple(keep)
        if key not in time_acc:
            ts = [times[i] for i in keep]
            time_acc[key] = add(struct.pack("<%df" % len(ts), *ts), 5126, len(ts), "SCALAR", [ts[0]], [ts[-1]])
        return time_acc[key]

    samplers, channels = [], []

    def q16(q):
        return [max(-32767, min(32767, int(round(c * 32767)))) for c in (q.x, q.y, q.z, q.w)]

    for nm in names:
        tr = rot[nm]
        tol = TOL_FINGER_DEG if ("Hand" in nm and not nm.endswith("Hand")) else TOL_BODY_DEG
        keep = reduce_keys(tr, lambda a, b, u: a.slerp(b, u), lambda a, b: qangle(a, b), tol)
        vals = []
        for i in keep:
            vals += q16(tr[i].normalized())
        a = add(struct.pack("<%dh" % len(vals), *vals), 5122, len(keep), "VEC4", normalized=True)
        samplers.append({"input": time_accessor(keep), "output": a, "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": idx[nm], "path": "rotation"}})
    keep = reduce_keys(pos, lambda a, b, u: a.lerp(b, u), lambda a, b: (a - b).length, TOL_HIPS_M)
    flat = []
    for i in keep:
        flat += [pos[i].x, pos[i].y, pos[i].z]
    a = add(struct.pack("<%df" % len(flat), *flat), 5126, len(keep), "VEC3")
    samplers.append({"input": time_accessor(keep), "output": a, "interpolation": "LINEAR"})
    channels.append({"sampler": len(samplers) - 1, "target": {"node": idx[P + "Hips"], "path": "translation"}})

    while len(blob) % 4:
        blob.append(0)
    views[0]["byteLength"] = len(blob)
    gl = {
        "asset": {"version": "2.0", "generator": "colosseum tools/cast/build_clips.py"},
        "scene": 0, "scenes": [{"name": name, "nodes": [0]}],
        "nodes": nodes,
        "animations": [{"name": name, "samplers": samplers, "channels": channels}],
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": views, "accessors": accs,
    }
    js = json.dumps(gl, separators=(",", ":")).encode()
    while len(js) % 4:
        js += b" "
    total = 12 + 8 + len(js) + 8 + len(blob)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with open(tmp, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack("<II", len(blob), 0x004E4942))
        f.write(blob)
    os.replace(tmp, path)


# ---------------------------------------------------------------------------

def hips_ref():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(ROOT / SS / "sword and shield idle (4).fbx"))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    mw = arm.matrix_world
    h = (mw @ arm.data.bones[P + "Hips"].head_local).z
    toe = min((mw @ arm.data.bones[P + s + "ToeBase"].head_local).z for s in ("Left", "Right"))
    return round(h - toe, 4)


def up_to_date(name):
    out = OUT / f"{name}.glb"
    cache = WORK / f"{name}.json"
    if not out.exists() or not cache.exists():
        return False
    pack, fname = CLIPS[name][0], CLIPS[name][1]
    deps = [ROOT / pack / (fname + ".fbx"), Path(__file__)]
    return out.stat().st_mtime > max(d.stat().st_mtime for d in deps)


def write_manifest():
    clips = {}
    for nm in CLIPS:
        c = WORK / f"{nm}.json"
        if c.exists() and (OUT / f"{nm}.glb").exists():
            clips[nm] = json.loads(c.read_text())
    # Authored clips (tools/cast/author_clips2.py -> authored.json) live in the same manifest. Keep
    # them on every rebuild so a build_clips.py run never drops another lane's clips (2026-11-30:
    # an --analyze run 9 s after that lane's merge removed thrust_1h_shield). Built clips win a name clash.
    auth_p = OUT / "authored.json"
    if auth_p.exists():
        for nm, r in json.loads(auth_p.read_text()).get("clips", {}).items():
            if nm not in clips and (GAME / r["file"]).exists():
                clips[nm] = r
    by_action = {}
    for nm, r in clips.items():
        if r.get("rejected"):            # kept in clips (file exists), never offered by class
            continue
        for cl in r["weapon_classes"]:
            by_action.setdefault(cl, {}).setdefault(r["action"], []).append(nm)
    man = {
        "about": "Shared gladiator moveset built by tools/cast/build_clips.py from Mixamo packs. Format: tools/cast/README.md (Clips).",
        "skeleton": "Mixamo 65-bone (mixamorig:*), three.js names drop the ':' (mixamorigHips)",
        "units": "metres", "up": "+Y", "forward": "+Z", "left": "+X",
        "fps": FPS, "hips_ref_height_m": HIPS_REF,
        "yaw_convention": "radians about +Y, positive = turning to the fighter's left (counter-clockwise from above), same sign as three.js rotation.y",
        "root_motion_convention": "xz_m[k] = ground travel at k/fps in the fighter's frame at t=0: x>0 = to his left, z>0 = forward. root_yaw.rad[k] = heading change (turn clips only). Both are already REMOVED from the clip: source = Translate(xz_m * body_hips/hips_ref_height_m) * RotY(rad) * clip, so the game must move and turn the fighter by them.",
        "total_kb": round(sum(r["kb"] for r in clips.values()), 1),
        "by_class": by_action,
        "clips": clips,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "manifest.json").write_text(json.dumps(man, indent=1))
    log(f"manifest: {len(clips)} clips, {man['total_kb']} KB")


def main():
    global HIPS_REF
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    force = "--force" in args
    analyze = "--analyze" in args       # re-measure into the cache + manifest; never writes a GLB
    if "--manifest-only" in args:       # rewrite manifest.json from the caches (+ authored.json) only
        HIPS_REF = json.loads((OUT / "manifest.json").read_text())["hips_ref_height_m"]
        write_manifest()
        print("BUILD_CLIPS_DONE", flush=True)
        return
    names = [a for a in args if not a.startswith("--")] or list(CLIPS)
    bad = [a for a in names if a not in CLIPS]
    assert not bad, f"unknown clips {bad}"
    HIPS_REF = hips_ref()
    log("hips_ref_height_m", HIPS_REF)
    for nm in names:
        if analyze:
            if not (OUT / f"{nm}.glb").exists():
                log(f"{nm}: no GLB, skipped (--analyze never builds)")
                continue
            try:
                build(nm, write=False)
            except Exception as e:
                import traceback
                traceback.print_exc()
                log(f"{nm}: ANALYZE FAILED {e!r}")
            continue
        if not force and up_to_date(nm):
            log(f"{nm}: up to date")
            continue
        try:
            build(nm)
        except Exception as e:
            import traceback
            traceback.print_exc()
            log(f"{nm}: FAILED {e!r}")
    write_manifest()
    print("BUILD_CLIPS_DONE", flush=True)


main()
