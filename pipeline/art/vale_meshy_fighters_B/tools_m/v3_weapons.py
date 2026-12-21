"""Ardit v3 (owner-approved last attempt, 2026-12-16): the spear and the glass pavise are PART of the Meshy mesh.
Used by bl_build.py when the Meshy source folder ends in _v3. Blender world frame: -Y forward, +Z up, right hand at -X.

segment()      : find the spear and shield vertices, scale the model so the BODY (helmet top) is BODY_TOP tall, skin the
                 spear 100 % to RightHand and the shield 100 % to LeftForeArm (rigid weapons, no flop)
thrusts()      : author attack1 / attack2 as spear thrusts (the free Mixamo pack has no spear clip): wrist IK + spear
                 direction per frame on top of the idle body, with a small torso lean/twist
lock_arms()    : the shield arm is held at its modelled carry pose in EVERY clip (local rest = follows the torso only);
                 the spear arm is held too except in the attacks and casts
measure()      : pass criteria per clip and frame: shield-vs-body clearance / penetration, spear-in-fist distance,
                 weapon tip / shield top jitter, spear-vs-body clearance, lowest body point
"""
import math, os
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

BODY_TOP = float(__import__("os").environ.get("V3_BODY_TOP", "2.15"))   # owner 2026-12-16: on-screen size like the old Ardit
SPEAR_TIP_Z = float(__import__("os").environ.get("V3_SPEAR_TIP", "2.62"))   # spear tip height at rest (old model top 2.42)
SPEAR_BUTT_Z = 0.22      # the butt rides above the floor so crouches / falls do not drive it under
ARM_CLEAR = {"L": float(__import__("os").environ.get("ARM_L", "0.03")), "R": float(__import__("os").environ.get("ARM_R", "0.05"))}   # rest clearance kept weapon-to-body when the arms come in (the spear passes the
                                      # swinging right leg in stunned / taunt / dash, so it keeps more)
SHIELD_YAW = float(__import__("os").environ.get("V3_SHIELD_YAW", "20"))
SHIELD_SCALE = float(__import__("os").environ.get("V3_SHIELD_SCALE", "0.68"))   # owner: shield "not huge"; scaled about the left fist
R_BONES = ("mixamorig:RightArm", "mixamorig:RightForeArm", "mixamorig:RightHand")
L_CHAIN = ("mixamorig:LeftShoulder", "mixamorig:LeftArm", "mixamorig:LeftForeArm", "mixamorig:LeftHand")
R_CHAIN = ("mixamorig:RightShoulder",) + R_BONES
# the free Mixamo pack has no spear-and-shield set: every clip that moves the spear arm is authored here
# role: (frames at 24 fps, [(u, hand offset from the shoulder [right, forward, up] or None = carry pose,
#                              spear direction [right, forward, up], torso weight)])
# VALE plays every attack / cast clip so that 40 % of its length (actors.ts IMPACT_AT) lands on the sim's impact
# (attack: catalog attack.windup x the attack period; cast: the ability's castTime), then lets the rest follow through.
# So each clip's strike (spear fully extended / spear planted / spear at the top) is keyed at u = STRIKE = 0.40, the wind-up
# fills 0..0.40 (the swing sound starts at u = 0) and the recovery 0.40..1.
STRIKE = 0.40
SK = STRIKE + 0.02    # key time: the tip completes 95 % of its travel ~1 frame before the key (measured), so the key sits
                      # just after 0.40 and the visible contact lands on the impact (tools/timing_table.py)
# 2026-12-16: measured on the export (timing_table.py) the attacks' tip reached 95 % of its travel at u 0.36 with the key at
# SK (one 30 fps frame = 39 ms early in game); the thrust keys sit at SKA so the contact frame is u 0.40
SKA = STRIKE + float(__import__("os").environ.get("V3_SKA", "0.08"))   # 0.06 still left attack2 one frame early (measured)
# the ult's raise key sits at SKA too: with the attacks moved, the ult's raise reached 95 % at u 0.333 (-58 ms, measured
# arditk1 vs arditr0: the ult's authored path changes when the attack keys change; cause not found, see the audit)
CONT_W = float(__import__("os").environ.get("V3_CONT_W", "0.08"))   # IK elbow-branch continuity weight (m per rad); 0.25 froze the branch -> 1-frame 1.3 m tip jump in the ult
AUTHORED = {
    # hand offsets keep the grip ~0.3 m right of the shoulder so the spear butt passes BESIDE the body, the tip
    # angled slightly inward (classic spear-and-shield overhand/underhand thrust)
    "attack1": (20, [(0.00, None, None, 0.0), (0.22, (0.30, -0.15, -0.15), (-0.06, 1.0, 0.06), 0.3),
                     (SKA, (0.27, 0.52, -0.10), (-0.12, 1.0, -0.05), 1.0), (0.58, (0.27, 0.47, -0.12), (-0.12, 1.0, -0.06), 0.9),
                     (1.00, None, None, 0.0)]),
    "attack2": (20, [(0.00, None, None, 0.0), (0.22, (0.34, -0.08, 0.20), (-0.04, 1.0, -0.12), 0.3),
                     (SKA, (0.30, 0.48, 0.02), (-0.10, 1.0, -0.32), 1.0), (0.58, (0.30, 0.44, -0.02), (-0.10, 1.0, -0.34), 0.9),
                     (1.00, None, None, 0.0)]),
    # Q (Lancing Run, a dash): spear levelled forward at the release
    "cast_a1": (18, [(0.00, None, None, 0.0), (0.20, (0.32, -0.10, -0.10), (-0.04, 1.0, 0.10), 0.3),
                     (STRIKE, (0.27, 0.45, -0.10), (-0.10, 1.0, -0.04), 0.9), (0.75, (0.27, 0.42, -0.10), (-0.10, 1.0, -0.04), 0.8),
                     (1.00, None, None, 0.0)]),
    # W (Glare, a cone): low sweeping thrust across the cone
    "cast_a2": (18, [(0.00, None, None, 0.0), (0.22, (0.33, -0.05, -0.28), (0.25, 1.0, -0.20), 0.3),
                     (STRIKE, (0.18, 0.50, -0.28), (-0.25, 1.0, -0.25), 1.0), (0.62, (0.18, 0.46, -0.28), (-0.25, 1.0, -0.25), 0.8),
                     (1.00, None, None, 0.0)]),
    # E (Spire Strike, around himself): lift, then drive the butt down at the release
    "cast_a3": (16, [(0.00, None, None, 0.0), (0.24, (0.26, 0.25, 0.30), (0.0, 0.10, 1.0), 0.3),
                     (STRIKE, (0.28, 0.30, -0.22), (0.0, 0.10, 1.0), 0.8), (0.68, (0.28, 0.30, -0.22), (0.0, 0.10, 1.0), 0.8),
                     (1.00, None, None, 0.0)]),
    # R (Muster, a rally around himself): the spear raised high at the release
    "cast_ult": (24, [(0.00, None, None, 0.0), (0.18, (0.32, -0.05, -0.05), (0.0, 0.6, 0.8), 0.2),
                      (SKA, (0.30, 0.15, 0.35), (0.05, 0.25, 1.0), 0.4), (0.75, (0.30, 0.15, 0.33), (0.05, 0.25, 1.0), 0.4),
                      (1.00, None, None, 0.0)]),
}
FREE_RIGHT = set(AUTHORED)


def _co(body):
    co = np.empty(len(body.data.vertices) * 3, dtype=np.float64)
    body.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    mw = np.array(body.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


def _shorten_spear(body, spear, fist, s, log):
    """slide the spearhead down and the butt cap up ALONG the shaft, compressing only plain shaft between them and the
    fist, so the cross-sections (blade, fist grip, butt cap) keep their modelled shape"""
    P = _co(body); S = P[spear]
    a = S[np.argmax(S[:, 2])] - S[np.argmin(S[:, 2])]; a /= np.linalg.norm(a)
    B = S[np.argmin(S[:, 2])]
    t = (P - B) @ a
    tt = t[spear].max()
    tg = float(((P[fist].mean(axis=0) - B) @ a))
    head = 0.36 * s; cap = 0.08
    d_top = max(0.0, (B + a * tt)[2] - SPEAR_TIP_Z) / a[2]
    d_bot = max(0.0, SPEAR_BUTT_Z - B[2]) / a[2]
    g_hi, g_lo = tg + 0.12, tg - 0.12
    h0 = tt - head
    new_t = t.copy()
    m = spear & (t >= h0); new_t[m] = t[m] - d_top
    m = spear & (t > g_hi) & (t < h0); new_t[m] = g_hi + (t[m] - g_hi) * (h0 - d_top - g_hi) / (h0 - g_hi)
    m = spear & (t <= cap); new_t[m] = t[m] + d_bot
    m = spear & (t > cap) & (t < g_lo); new_t[m] = g_lo - (g_lo - t[m]) * (g_lo - cap - d_bot) / (g_lo - cap)
    Pn = P + np.outer(new_t - t, a)
    mw_inv = np.linalg.inv(np.array(body.matrix_world))
    L = Pn @ mw_inv[:3, :3].T + mw_inv[:3, 3]
    body.data.vertices.foreach_set("co", L.astype(np.float32).ravel()); body.data.update()
    log("v3 spear shortened: tip -%.2f m (to %.2f), butt +%.2f m (to %.2f), length %.2f -> %.2f m" % (
        d_top, SPEAR_TIP_Z, d_bot, SPEAR_BUTT_Z, tt, tt - d_top - d_bot))


def _arms_in(tgt, body, spear, shield, fist, log):
    """Meshy's A-pose holds both weapons far out (idle footprint 2.2 m vs the old Ardit's 1.62 m). Bring each WEAPON
    in by PARALLEL translation: the upper arm drops by a, the forearm by b more, and the bone that carries the weapon
    (hand for the spear, forearm for the shield) turns back so the weapon keeps its upright orientation (a plain arm
    rotation would swing the spear top OUTWARD). Largest inward move that keeps ARM_CLEAR between weapon and body
    (and the hand >= 4 cm off the body) is baked as the new rest pose."""
    from mathutils.kdtree import KDTree
    P = _co(body)
    gn = {g.index: g.name for g in body.vertex_groups}
    dom = [gn[max(v.groups, key=lambda g: g.weight).group] if len(v.groups) else "" for v in body.data.vertices]

    def is_arm(d):
        if PROPMAT:
            # v5a (2026-12-17): the upper arm and shoulder are obstacles too. Excluding them let the first ardit_v5a
            # build slide the spear 50 cm in, through its own right shoulder (41 body verts inside the shaft).
            return any(k in d for k in ("ForeArm", "Hand")) or d.startswith("Bone_")
        return any(k in d for k in ("Arm", "Hand", "Shoulder")) or d.startswith("Bone_")
    rest = np.array([not is_arm(d) for d in dom]) & ~shield & ~spear & ~fist
    kd = KDTree(int(rest.sum()))
    for i, v in enumerate(P[rest]):
        kd.insert(Vector(v), i)
    kd.balance()
    B = tgt.data.bones
    def rot(deg, sgn):
        return np.array(Matrix.Rotation(math.radians(sgn * deg), 3, Vector((0, 1, 0))))
    plan = {}
    for side, sgn, mask, carry in (("L", 1, shield, "fore"), ("R", -1, spear, "hand")):
        S = np.array(B["mixamorig:%sArm" % ("Left" if side == "L" else "Right")].head_local)
        E = np.array(B["mixamorig:%sForeArm" % ("Left" if side == "L" else "Right")].head_local)
        H = np.array(B["mixamorig:%sHand" % ("Left" if side == "L" else "Right")].head_local)
        W = P[mask][::3]
        best = (0.0, 0, 0)
        for a in range(0, 36, 3):
            for bb in (range(0, 46, 3) if carry == "hand" else (0,)):
                E2 = S + rot(a, sgn) @ (E - S)
                H2 = E2 + rot(a + bb, sgn) @ (H - E)
                d = (E2 - E) if carry == "fore" else (H2 - H)
                Wt = W + d
                if min(kd.find(Vector(w))[2] for w in Wt[::2]) < ARM_CLEAR[side] or kd.find(Vector(H2))[2] < 0.04:
                    continue
                gain = -sgn * d[0]          # inward = toward x 0 (left side has +x)
                if gain > best[0]:
                    best = (gain, a, bb)
        plan[side] = best
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="POSE")
    for side, sgn, carry in (("L", 1, "fore"), ("R", -1, "hand")):
        _, a, bb = plan[side]
        nm = "Left" if side == "L" else "Right"
        ua, fa, hd = (tgt.pose.bones["mixamorig:%s%s" % (nm, k)] for k in ("Arm", "ForeArm", "Hand"))
        def turn(pb, deg):
            R = Matrix.Rotation(math.radians(sgn * deg), 4, Vector((0, 1, 0)))
            pb.matrix = Matrix.Translation(pb.head) @ R @ Matrix.Translation(-pb.head) @ pb.matrix
            bpy.context.view_layer.update()
        turn(ua, a)
        turn(fa, bb if carry == "hand" else -a)
        if carry == "hand":
            turn(hd, -(a + bb))
    dg = bpy.context.evaluated_depsgraph_get()
    me = body.evaluated_get(dg).to_mesh()
    co = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get("co", co)
    body.evaluated_get(dg).to_mesh_clear()
    body.data.vertices.foreach_set("co", co); body.data.update()
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    W = _co(body)
    log("v3 weapons brought in (parallel): shield %.0f cm (arm %d deg), spear %.0f cm (arm %d + forearm %d deg); rest width %.2f m" % (
        plan["L"][0] * 100, plan["L"][1], plan["R"][0] * 100, plan["R"][1], plan["R"][2], W[:, 0].max() - W[:, 0].min()))


PROPMAT = False   # set by bl_build for *_v5a sources


def _mat_mask(body, prefix):
    mi = {i for i, m in enumerate(body.data.materials) if m and m.name.startswith(prefix)}
    m = np.zeros(len(body.data.vertices), bool)
    for p in body.data.polygons:
        if p.material_index in mi:
            m[list(p.vertices)] = True
    return m


def segment(tgt, body, log):
    P = _co(body)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    if PROPMAT:
        # v5a (2026-12-17): spear and pavise are separate Meshy props joined by tools/bl_prop_v5.py as their own
        # materials, so they are found by material, not by position
        spear, shield_all = _mat_mask(body, "prop_spear"), _mat_mask(body, "prop_pavise")
        # 2026-12-17 back round: the guards (floor, body, room) steer by the pavise PROP itself; its back assembly
        # (prop_pavise_wood / _strap / _steel, bl_prop_v5.py) rides on it, inside its outline, at most 2 cm off the
        # inner face. The checks (measure) and the death drop use the whole shield (shield_all).
        shield = _mat_mask(body, "prop_pavise") & ~(_mat_mask(body, "prop_pavise_"))
        S_ = P[spear]; a0 = S_[np.argmin(S_[:, 2])]; a1 = S_[np.argmax(S_[:, 2])]
        ax = (a1 - a0) / np.linalg.norm(a1 - a0)
        rel = P - a0
        d_ax = np.linalg.norm(rel - np.outer(rel @ ax, ax), axis=1)
        lowq = spear & (z < np.percentile(S_[:, 2], 60))
        shaft_r = float(np.median(d_ax[lowq]))
        low = lowq
    else:
        # spear: lower shaft (below the fist, far right of the right leg) fixes the vertical axis
        low = (x < -0.70) & (z < 0.95) & (z > 0.15)
        hi = (x < -0.70) & (z > 1.75) & (z < 2.05)
        c0 = np.median(P[low][:, :2], axis=0); c1 = np.median(P[hi][:, :2], axis=0)
        z0, z1 = np.median(P[low][:, 2]), np.median(P[hi][:, 2])
        a0 = np.array([c0[0], c0[1], z0]); a1 = np.array([c1[0], c1[1], z1])
        ax = (a1 - a0) / np.linalg.norm(a1 - a0)
        rel = P - a0
        d_ax = np.linalg.norm(rel - np.outer(rel @ ax, ax), axis=1)
        shaft_r = float(np.median(d_ax[low]))
        hand_z = (tgt.matrix_world @ tgt.data.bones["mixamorig:RightHand"].head_local).z
        in_fist = (z > hand_z - 0.16) & (z < hand_z + 0.16)
        spear = (x < -0.70) & ~in_fist
        spear |= in_fist & (d_ax < shaft_r + 0.010)
        spear &= (d_ax < 0.16)                         # the blade is wider than the shaft, the fist/forearm is further out
        # shield: the plate beside the left fist (left fist / forearm armour end at x 0.61, shield starts at x 0.66)
        shield = x > 0.635
    top_body = z[~spear].max()
    s = BODY_TOP / float(top_body)
    log("v3 segment: spear verts %d (shaft r %.3f, axis tilt %.1f deg), shield verts %d, body top %.3f -> scale %.3f" % (
        int(spear.sum()), shaft_r, math.degrees(math.acos(min(1.0, abs(ax[2])))), int(shield.sum()), top_body, s))
    # uniform scale about the origin (both objects sit at the origin with no scale: checked)
    assert tgt.matrix_world.translation.length < 1e-4 and body.matrix_world.translation.length < 1e-4
    body.data.transform(Matrix.Scale(s, 4)); body.data.update()
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in tgt.data.edit_bones:
        eb.head = eb.head * s; eb.tail = eb.tail * s
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    # rigid weapons
    for name, mask in (("mixamorig:RightHand", spear), ("mixamorig:LeftForeArm", shield)):
        idx = np.nonzero(mask)[0].tolist()
        for g in body.vertex_groups:
            g.remove(idx)
        vg = body.vertex_groups.get(name) or body.vertex_groups.new(name=name)
        vg.add(idx, 1.0, "REPLACE")
    # rigid fist: Meshy's right finger chain (Bone_023...) hangs off the FOREARM and most fist vertices are forearm-
    # weighted, so turning the wrist would tear the fist off the shaft. Everything past the wrist goes 100 % to the hand.
    P = _co(body)
    hb = tgt.data.bones["mixamorig:RightHand"]; fb = tgt.data.bones["mixamorig:RightForeArm"]
    wr = np.array(hb.head_local); el = np.array(fb.head_local)
    fdir = (wr - el) / np.linalg.norm(wr - el)
    past = ((P - wr) @ fdir > -0.03) & (np.linalg.norm(P - wr, axis=1) < 0.24) & ~spear & (P[:, 0] < -0.5)
    idx = np.nonzero(past)[0].tolist()
    for g in body.vertex_groups:
        g.remove(idx)
    body.vertex_groups["mixamorig:RightHand"].add(idx, 1.0, "REPLACE")
    log("v3 rigid fist: %d vertices past the right wrist skinned 100%% to the hand" % len(idx))
    _shorten_spear(body, spear, past, s, log)
    if SHIELD_SCALE != 1.0:
        P = _co(body); c = np.array(tgt.data.bones["mixamorig:LeftHand"].head_local)
        # pivot: the point of the plate nearest the left hand (the grip), so the fist keeps its hold
        g = P[shield][np.argmin(np.linalg.norm(P[shield] - c, axis=1))]
        P[shield] = g + (P[shield] - g) * SHIELD_SCALE
        if SHIELD_YAW:
            # cant the face toward the front (owner 2026-12-16: from the fixed 52-degree camera a shield whose face
            # points straight out to the side reads as a flat board whenever he runs across the screen)
            a = math.radians(-SHIELD_YAW); c, s_ = math.cos(a), math.sin(a)
            Rz = np.array([[c, -s_, 0], [s_, c, 0], [0, 0, 1]])
            P[shield] = g + (P[shield] - g) @ Rz.T
        body.data.vertices.foreach_set("co", P.astype(np.float32).ravel()); body.data.update()
        log("v3 shield scaled x%.2f about its grip, face canted %d deg toward the front" % (SHIELD_SCALE, SHIELD_YAW))
    _arms_in(tgt, body, spear, shield, past, log)
    P = _co(body)
    gn = {g.index: g.name for g in body.vertex_groups}

    def dom(i):
        gs = body.data.vertices[i].groups
        return gn[max(gs, key=lambda g: g.weight).group] if len(gs) else ""
    doms = [dom(i) for i in range(len(P))]
    larm = np.array([("Left" in d and ("ForeArm" in d or "Hand" in d)) or d in ("Bone_018", "Bone_048", "Bone_049")
                     for d in doms]) & ~shield
    rarm = np.array([("Right" in d and ("ForeArm" in d or "Hand" in d)) or (d.startswith("Bone_") and P[i, 0] < -0.3)
                     for i, d in enumerate(doms)]) & ~spear
    fist = past
    tip_i = int(np.argmax(np.where(spear, P[:, 2], -9)))
    butt_i = int(np.argmin(np.where(spear, P[:, 2], 9)))
    shtop_i = int(np.argmax(np.where(shield, P[:, 2], -9)))
    spearhead = spear & (P[:, 2] > P[tip_i, 2] - 0.36 * s)
    return {"spear": spear, "shield": shield, "shield_all": shield_all if PROPMAT else shield, "larm": larm, "fist": fist, "spearhead": spearhead,
            "tip": tip_i, "butt": butt_i, "shield_top": shtop_i, "scale": s, "shaft_r": shaft_r * s, "rarm": rarm | past, "P0": P}


# ------------------------------------------------------------------------------------------------ authored thrusts
def _fcurves(act):
    try:
        return list(act.layers[0].strips[0].channelbag(act.slots[0]).fcurves)
    except Exception:
        return list(act.fcurves)


def _remove_bones(act, names):
    try:
        coll = act.layers[0].strips[0].channelbag(act.slots[0]).fcurves
    except Exception:
        coll = act.fcurves
    for fc in list(coll):
        if '"' in fc.data_path and fc.data_path.split('"')[1] in names:
            coll.remove(fc)


def _trim(act, f_end):
    for fc in _fcurves(act):
        kp = fc.keyframe_points
        for k in reversed(range(len(kp))):
            if kp[k].co[0] > f_end + 1e-6:
                kp.remove(kp[k])
        fc.update()


def _use(tgt, act):
    ad = tgt.animation_data or tgt.animation_data_create()
    ad.action = act
    try:
        ad.action_slot = act.slots[0]
    except Exception:
        pass


def _rot_about(pb, head, R):
    pb.matrix = Matrix.Translation(head) @ R.to_4x4() @ Matrix.Translation(-head) @ pb.matrix
    bpy.context.view_layer.update()


def _smooth(u):
    u = max(0.0, min(1.0, u))
    return u * u * (3 - 2 * u)


def _frame(x, y):
    x = x.normalized(); n = x.cross(y).normalized(); return Matrix((x, n, x.cross(n))).transposed()


def thrusts(tgt, actions, seg, log):
    """the AUTHORED spear-arm clips. The forearm, the fist and the spear move as ONE rigid unit (the wrist stays at its
    modelled grip, so the fist never deforms or leaves the shaft); per frame the unit is placed so the spear points
    along D with the wrist at P (1-D search around D, continuous from the last frame), the upper arm closes the chain."""
    F, RT_, UP = Vector((0, -1, 0)), Vector((-1, 0, 0)), Vector((0, 0, 1))
    P0 = seg["P0"]
    a0 = Vector(P0[seg["tip"]] - P0[seg["butt"]]).normalized()
    B = tgt.data.bones
    S0, E0, W0 = B["mixamorig:RightArm"].head_local, B["mixamorig:RightForeArm"].head_local, B["mixamorig:RightHand"].head_local
    L1, L2 = (E0 - S0).length, (W0 - E0).length
    f0 = (W0 - E0).normalized()
    th = math.acos(max(-1.0, min(1.0, f0.dot(a0))))
    fore_rest = B["mixamorig:RightForeArm"].matrix_local.to_3x3()
    log("v3 spear unit: upper arm %.3f m, forearm %.3f m, forearm-to-spear angle %.1f deg" % (L1, L2, math.degrees(th)))
    for role, (N, ks) in AUTHORED.items():
        if role not in actions:
            continue
        act = actions[role]
        f0_ = int(act.frame_range[0])
        _trim(act, f0_ + N)
        _remove_bones(act, set(R_BONES) | {"mixamorig:Spine"})
        _use(tgt, act)
        phis = None
        for _pass in (0, 1):
          prev_phi = None; worst = 0.0; found = []
          for i in range(N + 1):
              f = f0_ + i; u = i / N
              bpy.context.scene.frame_set(f)
              ua_ = tgt.pose.bones["mixamorig:RightArm"]; fa = tgt.pose.bones["mixamorig:RightForeArm"]
              hd = tgt.pose.bones["mixamorig:RightHand"]; sp = tgt.pose.bones["mixamorig:Spine"]
              for pb in (ua_, fa, hd, sp):
                  pb.rotation_quaternion = (1, 0, 0, 0)
              bpy.context.view_layer.update()
              j = max(k for k in range(len(ks) - 1) if ks[k][0] <= u + 1e-9)
              ua, pa, da, wa = ks[j]; ub, pbk, db, wb = ks[j + 1]
              t = _smooth((u - ua) / (ub - ua))
              w = wa + (wb - wa) * t
              _rot_about(sp, sp.head.copy(), (Matrix.Rotation(math.radians(24 * w), 3, UP) @
                                              Matrix.Rotation(math.radians(-16 * w), 3, RT_)))
              S = ua_.head.copy(); Hc = hd.head.copy()
              Dc = (fa.matrix.to_3x3() @ fore_rest.inverted() @ a0).normalized()     # carry pose, this frame

              def target(p, d):
                  if p is None:
                      return Hc, Dc
                  k = BODY_TOP / 2.42      # the offsets were authored on the 2.42 m body
                  if PROPMAT:
                      # v5a: a different body; scale by its arm too (ardit_v3's spear arm: 0.288 + 0.332 m)
                      k *= (L1 + L2) / 0.620
                  return S + (RT_ * p[0] + F * p[1] + UP * p[2]) * k, (RT_ * d[0] + F * d[1] + UP * d[2]).normalized()
              Pa, Da = target(pa, da); Pb, Db = target(pbk, db)
              P = Pa.lerp(Pb, t)
              D = Da.slerp(Db, t) if (Da - Db).length > 1e-6 else Da
              # cone of forearm directions at angle th from D
              uu = (RT_ - D * D.dot(RT_)).normalized(); vv = D.cross(uu).normalized()   # stable reference (D never points sideways)
              best = None
              for k in range(144):
                  phi = 2 * math.pi * k / 144
                  fv = D * math.cos(th) + (uu * math.cos(phi) + vv * math.sin(phi)) * math.sin(th)
                  E = P - fv * L2
                  r = abs((E - S).length - L1)
                  cont = 0.0 if prev_phi is None else abs(math.atan2(math.sin(phi - prev_phi), math.cos(phi - prev_phi)))
                  key = r + CONT_W * cont + (0.0 if prev_phi is not None else 0.001 * E.z)
                  if best is None or key < best[0]:
                      best = (key, phi, fv, E, r)
              _, prev_phi, fv, E, r = best
              found.append(prev_phi)
              if _pass == 0:
                  continue
              phi = phis[i]
              fv = D * math.cos(th) + (uu * math.cos(phi) + vv * math.sin(phi)) * math.sin(th)
              E = P - fv * L2; r = abs((E - S).length - L1)
              worst = max(worst, r)
              E2 = S + (E - S).normalized() * L1
              _rot_about(ua_, S, (fa.head - S).normalized().rotation_difference((E2 - S).normalized()).to_matrix())
              Q = _frame(fv, D) @ _frame(f0, a0).transposed()
              M = (Q @ fore_rest).to_4x4(); M.translation = fa.head.copy()
              fa.matrix = M
              bpy.context.view_layer.update()
              for pb in (ua_, fa, hd, sp):
                  pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
          if _pass == 0:
              ph = np.unwrap(np.array(found))
              k = np.exp(-0.5 * (np.arange(-3, 4) / 1.5) ** 2); k /= k.sum()
              phis = np.convolve(np.pad(ph, 3, mode="edge"), k, mode="valid").tolist()
        # despike: a frame whose forearm (= spear) orientation jumps > 25 deg away from the midpoint of its neighbours
        # while the neighbours agree is an IK branch flip (measured: one frame of the ult, tip 1.3 m off its path)
        names = ("mixamorig:RightArm", "mixamorig:RightForeArm", "mixamorig:RightHand", "mixamorig:Spine")
        fcs = {n: [None] * 4 for n in names}
        for fc in _fcurves(act):
            for n in names:
                if fc.data_path == 'pose.bones["%s"].rotation_quaternion' % n:
                    fcs[n][fc.array_index] = fc
        def q_at(n, f):
            return Quaternion([fcs[n][c].evaluate(f) for c in range(4)]).normalized()
        fixed = []
        for i in range(1, N):
            f = f0_ + i
            mid = q_at("mixamorig:RightForeArm", f - 1).slerp(q_at("mixamorig:RightForeArm", f + 1), 0.5)
            if math.degrees(q_at("mixamorig:RightForeArm", f).rotation_difference(mid).angle) > 25 and \
               math.degrees(q_at("mixamorig:RightForeArm", f - 1).rotation_difference(q_at("mixamorig:RightForeArm", f + 1)).angle) < 40:
                for n in names:
                    qm = q_at(n, f - 1).slerp(q_at(n, f + 1), 0.5)
                    for c in range(4):
                        for kp in fcs[n][c].keyframe_points:
                            if abs(kp.co[0] - f) < 1e-3:
                                kp.co[1] = qm[c]
                    for c in range(4):
                        fcs[n][c].update()
                fixed.append(i)
        log("v3 authored spear clip", role, "frames", N + 1, "worst wrist reach error %.1f cm" % (worst * 100),
            "despiked frames", fixed)
    tgt.animation_data.action = None


def lock_arms(tgt, actions, log, carry=None):
    """carry: local rotation (quaternion) for LeftArm; identity = the modelled pose"""
    for role, act in actions.items():
        names = set(L_CHAIN) | (set() if role in FREE_RIGHT else set(R_CHAIN))
        _remove_bones(act, names)
        f0, f1 = act.frame_range
        _use(tgt, act)
        for n in names:
            pb = tgt.pose.bones[n]
            pb.rotation_quaternion = carry if (carry is not None and n == "mixamorig:LeftArm") else (1, 0, 0, 0)
            for f in (f0, f1):
                pb.keyframe_insert("rotation_quaternion", frame=int(f), group=n)
    tgt.animation_data.action = None
    log("v3 arms locked: shield arm in every clip; spear arm except", sorted(FREE_RIGHT))


# ------------------------------------------------------------------------------------------------ pass criteria
from mathutils.bvhtree import BVHTree


def _bvh(body, P, mask):
    polys = [list(p.vertices) for p in body.data.polygons if all(mask[v] for v in p.vertices)]
    return BVHTree.FromPolygons([Vector(v) for v in P], polys, all_triangles=False), len(polys)


def _clear(bvh, pts, cap=0.5):
    best = cap
    for v in pts:
        loc, _, _, d = bvh.find_nearest(Vector(v), best)
        if loc is not None:
            best = min(best, d)
    return best


def _inside(bvh, pts):
    """vertices inside the (closed) weapon solid: odd hit count along +Z AND along -Z"""
    n = 0
    for v in pts:
        ok = True
        for dv in (Vector((0, 0, 1)), Vector((0, 0, -1))):
            o = Vector(v); hits = 0
            for _ in range(16):
                loc, _, _, _ = bvh.ray_cast(o, dv, 3.0)
                if loc is None:
                    break
                hits += 1; o = loc + dv * 1e-4
            if hits % 2 == 0:
                ok = False
                break
        n += ok
    return n


def _signed(bvh, pts):   # kept for shield_room: unsigned clearance (Meshy normals are not consistent)
    return _clear(bvh, pts)


def _hf(a):
    """largest deviation of a path point from the cubic predicted by its 4 neighbours (jitter, not speed)"""
    if len(a) < 5:
        return 0.0
    pred = (-a[:-4] + 4 * a[1:-3] + 4 * a[3:-1] - a[4:]) / 6.0
    return float(np.linalg.norm(a[2:-2] - pred, axis=1).max())


def finger_mask(body, seg):
    P = _co(body)
    gn = {g.index: g.name for g in body.vertex_groups}
    out = np.zeros(len(P), bool)
    for i, v in enumerate(body.data.vertices):
        if seg["spear"][i] or not len(v.groups):
            continue
        d = gn[max(v.groups, key=lambda g: g.weight).group]
        if P[i, 0] < -0.3 and (d.startswith("Bone_") or d.startswith("x_aux") or "RightHandMiddle" in d or "middle" in d and d.endswith("_r")):
            out[i] = True
    return out


def shield_room(tgt, body, actions, seg, roles=("run", "walk", "victory", "stunned", "idle"), step=2):
    """lowest signed distance (m) of the body (not the shield arm) to the shield over the given clips"""
    P0 = _co(body); shield = seg["shield"]
    bvh, _ = _bvh(body, P0, shield)
    lo = P0[shield].min(axis=0) - 0.08; hi = P0[shield].max(axis=0) + 0.08
    others = ~(shield | seg["spear"] | seg["larm"])
    fa = tgt.data.bones["mixamorig:LeftForeArm"].matrix_local
    dg = bpy.context.evaluated_depsgraph_get(); worst = 9.0
    for role in roles:
        if role not in actions:
            continue
        act = actions[role]; _use(tgt, act)
        for f in range(int(act.frame_range[0]), int(act.frame_range[1]) + 1, step):
            bpy.context.scene.frame_set(f)
            ob = body.evaluated_get(dg); me = ob.to_mesh()
            co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear()
            co = co.reshape(-1, 3)[others]
            inv = np.array((tgt.pose.bones["mixamorig:LeftForeArm"].matrix @ fa.inverted()).inverted())
            loc = co @ inv[:3, :3].T + inv[:3, 3]
            cand = loc[np.all((loc > lo) & (loc < hi), axis=1)]
            worst = min(worst, _signed(bvh, cand))
    tgt.animation_data.action = None
    return worst


def _axes(tgt):
    """the chest's world right / forward axes this frame"""
    n = "mixamorig:Spine2" if "mixamorig:Spine2" in tgt.pose.bones else "mixamorig:Spine"
    R = tgt.pose.bones[n].matrix.to_3x3() @ tgt.data.bones[n].matrix_local.to_3x3().inverted()
    return R @ Vector((-1, 0, 0)), R @ Vector((0, -1, 0))


def floor_guard(tgt, body, actions, seg, log, min_w=0.03, min_h=0.04):
    """The arms are held (shield) or authored (spear), so when the BODY crouches, rolls or falls the spear butt and the
    shield go under the floor (measured: recall -31 cm, dash -100 cm, death -61 cm). Per clip, per frame, find the
    smallest swing of that arm about its shoulder (about the chest's forward or right axis, one axis per clip) that
    keeps the weapon >= 0 and the hand >= 3 cm; dilate + smooth the angle curve so it never pops; key it."""
    P0 = _co(body)
    dg = bpy.context.evaluated_depsgraph_get()
    out = {}
    for role, act in actions.items():
        _use(tgt, act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        frames = list(range(f0, f1 + 1))
        for arm, carry_b, mask, hand in (("mixamorig:RightArm", "mixamorig:RightHand", seg["spear"], "mixamorig:RightHand"),
                                          ("mixamorig:LeftArm", "mixamorig:LeftForeArm", seg["shield"], "mixamorig:LeftHand")):
            need = {}
            data = []
            for f in frames:
                bpy.context.scene.frame_set(f)
                M = np.array(tgt.pose.bones[carry_b].matrix @ tgt.data.bones[carry_b].matrix_local.inverted())
                W = P0[mask][::2] @ M[:3, :3].T + M[:3, 3]
                Hd = np.array([tgt.pose.bones[hand].head, tgt.pose.bones[hand].tail])
                S = np.array(tgt.pose.bones[arm].head)
                rt, fw = _axes(tgt)
                data.append((W, Hd, S, rt, fw))
            if min(min(d[0][:, 2].min() - min_w, d[1][:, 2].min() - min_h) for d in data) >= 0:
                continue
            best = None
            for axk in (0, 1):
                for sgn in (1, -1):
                    angs = []
                    for W, Hd, S, rt, fw in data:
                        ax = Vector(rt if axk else fw)
                        a_ok = 150
                        for ang in range(0, 151, 2):
                            R = np.array(Matrix.Rotation(math.radians(sgn * ang), 3, ax))
                            if ((W - S) @ R.T + S)[:, 2].min() >= min_w and ((Hd - S) @ R.T + S)[:, 2].min() >= min_h:
                                a_ok = ang
                                break
                        angs.append(a_ok)
                    sc = (max(angs), sum(angs))
                    if best is None or sc < best[0]:
                        best = (sc, axk, sgn, angs)
            _, axk, sgn, angs = best
            a = np.array(angs, float)
            a = np.array([a[max(0, i - 3):i + 4].max() for i in range(len(a))])           # dilate +-3 frames
            k = np.exp(-0.5 * (np.arange(-4, 5) / 2.0) ** 2); k /= k.sum()
            a = np.convolve(np.pad(a, 4, mode="edge"), k, mode="valid")
            a = np.maximum(a, np.array(angs, float))                                       # never less than needed
            pb = tgt.pose.bones[arm]
            base = []
            for f in frames:
                bpy.context.scene.frame_set(f)
                base.append(pb.rotation_quaternion.copy())
            for f, q, ang in zip(frames, base, a):
                bpy.context.scene.frame_set(f)
                pb.rotation_quaternion = q; bpy.context.view_layer.update()
                rt, fw = _axes(tgt)
                _rot_about(pb, pb.head.copy(), Matrix.Rotation(math.radians(sgn * ang), 3, rt if axk else fw))
                pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
            out.setdefault(role, {})[arm.split(":")[1]] = {
                "weapon_lowest_before_cm": round(min(d[0][:, 2].min() for d in data) * 100, 1),
                "max_swing_deg": round(float(a.max()), 1), "axis": "chest_right" if axk else "chest_forward"}
    tgt.animation_data.action = None
    log("v3 floor guard (arm swing to keep the weapons above the floor):", out)
    return out


def _gdist(kd, W):
    """clearance of weapon W from the body: KD tree of body vertices vs weapon vertices, or ("seg", body pts, r) for
    a capsule from W[0] to W[1] (distance minus the shaft radius)"""
    if isinstance(kd, tuple) and kd[0] == "bvh":
        _, O, inv, bvh, lo, hi = kd
        # W here carries the swing: W = (S, R) packed by the caller as a 2-tuple
        S, R = W
        Ol = (O - S) @ R + S                      # undo the arm swing on the body instead (rigid inverse)
        loc = Ol @ inv[:3, :3].T + inv[:3, 3]
        cand = loc[np.all((loc > lo) & (loc < hi), axis=1)]
        if not len(cand):
            return 9.0
        return -1.0 if _inside(bvh, cand) else _clear(bvh, cand)
    if isinstance(kd, tuple):
        _, O, r = kd
        if not len(O):
            return 9.0
        a, b = W[0], W[1]; ab = b - a
        t = np.clip(((O - a) @ ab) / (ab @ ab), 0, 1)
        return float(np.linalg.norm(O - (a + t[:, None] * ab), axis=1).min() - r)
    return min((kd.find(Vector(w))[2] for w in W), default=9.0)


def body_guard(tgt, body, actions, seg, log, min_d=0.035, sub=3):
    """Some Mixamo clips bend or twist the body INTO a weapon whose arm is held still (channel / taunt: the hip into
    the spear; death / run: the hip into the shield). Per clip and arm, per frame, find the smallest swing of that arm
    about its shoulder (chest forward or right axis, one axis + sign per clip) that keeps every weapon vertex >= min_d
    from the rest of the body; dilate + smooth like floor_guard, then key it."""
    from mathutils.kdtree import KDTree
    P0 = _co(body)
    dg = bpy.context.evaluated_depsgraph_get()
    out = {}
    bvh_sh, _ = _bvh(body, P0, seg["shield"])
    lo_sh = P0[seg["shield"]].min(axis=0) - 0.08; hi_sh = P0[seg["shield"]].max(axis=0) + 0.08
    sides = (("mixamorig:RightArm", "mixamorig:RightHand", seg["spear"], ~(seg["spear"] | seg["shield"] | seg["rarm"])),
             ("mixamorig:LeftArm", "mixamorig:LeftForeArm", seg["shield"], ~(seg["spear"] | seg["shield"] | seg["larm"])))
    for role, act in actions.items():
        _use(tgt, act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        frames = list(range(f0, f1 + 1))
        posed = []
        for f in frames:
            bpy.context.scene.frame_set(f)
            ob = body.evaluated_get(dg); me = ob.to_mesh()
            co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear()
            posed.append(co.reshape(-1, 3))
        for arm, carry_b, mask, others in sides:
            data = []
            worst = 9.0
            for f, co in zip(frames, posed):
                bpy.context.scene.frame_set(f)
                W = co[mask][::(1 if mask is seg["shield"] else sub)]
                O = co[others]
                lo, hi = W.min(axis=0) - 0.4, W.max(axis=0) + 0.4
                O = O[np.all((O > lo) & (O < hi), axis=1)]
                kd = KDTree(max(1, len(O)))
                for i, v in enumerate(O):
                    kd.insert(Vector(v), i)
                kd.balance()
                S = np.array(tgt.pose.bones[arm].head)
                rt, fw = _axes(tgt)
                if mask is seg["shield"]:
                    # the thin plate: test in the shield's own frame against its surface (BVH) + inside parity, like
                    # measure() does, so a body vertex poking through between plate vertices is caught
                    Mc = np.array(tgt.pose.bones[carry_b].matrix @ tgt.data.bones[carry_b].matrix_local.inverted())
                    kd = ("bvh", O, np.linalg.inv(Mc), bvh_sh, lo_sh, hi_sh)
                elif mask is seg["spear"]:
                    # a body vertex can sit INSIDE the 4 cm shaft and still be > min_d from every shaft vertex: test the
                    # shaft as a capsule (axis segment, radius = shaft radius + min_d)
                    W = np.array([co[seg["butt"]], co[seg["tip"]]]); O_ = O
                    kd = ("seg", O_, seg["shaft_r"])
                dmin = _gdist(kd, (S, np.eye(3)) if kd[0] == "bvh" else W) if isinstance(kd, tuple) else _gdist(kd, W)
                worst = min(worst, dmin)
                data.append((W, S, rt, fw, kd, dmin))
            if worst >= min_d:
                continue
            best = None
            for axk in (0, 1):
                for sgn in (1, -1):
                    angs = []
                    for W, S, rt, fw, kd, dmin in data:
                        if dmin >= min_d:
                            angs.append(0); continue
                        ax = Vector(rt if axk else fw); a_ok = 40
                        for ang in range(1, 41, 1):
                            R = np.array(Matrix.Rotation(math.radians(sgn * ang), 3, ax))
                            Wr = (W - S) @ R.T + S
                            if (_gdist(kd, (S, R)) if (isinstance(kd, tuple) and kd[0] == "bvh") else _gdist(kd, Wr)) >= min_d:
                                a_ok = ang; break
                        angs.append(a_ok)
                    sc = (max(angs), sum(angs))
                    if best is None or sc < best[0]:
                        best = (sc, axk, sgn, angs)
            _, axk, sgn, angs = best
            a = np.array(angs, float)
            a = np.array([a[max(0, i - 3):i + 4].max() for i in range(len(a))])
            k = np.exp(-0.5 * (np.arange(-4, 5) / 2.0) ** 2); k /= k.sum()
            a = np.convolve(np.pad(a, 4, mode="edge"), k, mode="valid")
            a = np.maximum(a, np.array(angs, float))
            pb = tgt.pose.bones[arm]
            base = []
            for f in frames:
                bpy.context.scene.frame_set(f)
                base.append(pb.rotation_quaternion.copy())
            for f, q, ang in zip(frames, base, a):
                bpy.context.scene.frame_set(f)
                pb.rotation_quaternion = q; bpy.context.view_layer.update()
                rt, fw = _axes(tgt)
                _rot_about(pb, pb.head.copy(), Matrix.Rotation(math.radians(sgn * ang), 3, rt if axk else fw))
                pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
            out.setdefault(role, {})[arm.split(":")[1]] = {"closest_before_cm": round(worst * 100, 1),
                                                         "max_swing_deg": round(float(a.max()), 1)}
    tgt.animation_data.action = None
    log("v3 body guard (arm swing to keep the weapons off the body):", out)
    return out


def measure(tgt, body, actions, seg, hand_r, forearm_l, log, step=1):
    shield, spear, larm, rarm = seg.get("shield_all", seg["shield"]), seg["spear"], seg["larm"], seg["rarm"]
    P0 = _co(body)
    fing = seg["fist"]
    bvh_sh, nsh = _bvh(body, P0, shield); bvh_sp, nsp = _bvh(body, P0, spear)
    lo_sh = P0[shield].min(axis=0) - 0.08; hi_sh = P0[shield].max(axis=0) + 0.08
    lo_sp = P0[spear].min(axis=0) - 0.06; hi_sp = P0[spear].max(axis=0) + 0.06
    others_sh = ~(shield | spear | larm)
    others_sp = ~(shield | spear | rarm)
    fa_rest = tgt.data.bones[forearm_l].matrix_local
    hd_rest = tgt.data.bones[hand_r].matrix_local
    sp_a = P0[seg["butt"]]; sp_b = P0[seg["tip"]]
    ax0 = (sp_b - sp_a) / np.linalg.norm(sp_b - sp_a)

    def axis_dist(c, A, ax):
        r = c - A
        return float(np.linalg.norm(r - (r @ ax) * ax))
    fist_rest = axis_dist(P0[fing].mean(axis=0), sp_a, ax0)
    res = {"_info": {"shield_faces": nsh, "spear_faces": nsp, "finger_verts": int(fing.sum()),
                     "fist_centre_to_shaft_axis_rest_cm": round(fist_rest * 100, 2), "shaft_radius_cm": round(seg["shaft_r"] * 100, 2)}}
    dg = bpy.context.evaluated_depsgraph_get()
    for role, act in actions.items():
        _use(tgt, act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        rows, tips, tops = [], [], []
        for f in range(f0, f1 + 1, step):
            bpy.context.scene.frame_set(f)
            ob = body.evaluated_get(dg); me = ob.to_mesh()
            co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear()
            co = co.reshape(-1, 3)
            inv = np.array((tgt.pose.bones[forearm_l].matrix @ fa_rest.inverted()).inverted())
            loc = co[others_sh] @ inv[:3, :3].T + inv[:3, 3]
            cand = loc[np.all((loc > lo_sh) & (loc < hi_sh), axis=1)]
            sh = _clear(bvh_sh, cand); sh_in = _inside(bvh_sh, cand)
            Mh = np.array(tgt.pose.bones[hand_r].matrix @ hd_rest.inverted())
            invh = np.linalg.inv(Mh)
            loc2 = co[others_sp] @ invh[:3, :3].T + invh[:3, 3]
            cand2 = loc2[np.all((loc2 > lo_sp) & (loc2 < hi_sp), axis=1)]
            sp = _clear(bvh_sp, cand2); sp_in = _inside(bvh_sp, cand2)
            fing_loc = co[fing] @ invh[:3, :3].T + invh[:3, 3]           # fist in the spear's (hand's) frame
            fd = axis_dist(fing_loc.mean(axis=0), sp_a, ax0)
            tips.append(co[seg["tip"]].copy()); tops.append(co[seg["shield_top"]].copy())
            rows.append((sh, sp, fd, float(co[~(shield | spear), 2].min()), float(co[spear | shield, 2].min()), sh_in, sp_in))
        tips = np.array(tips); tops = np.array(tops)
        fps = bpy.context.scene.render.fps / step
        spd = lambda a: float((np.linalg.norm(np.diff(a, axis=0), axis=1) * fps).max()) if len(a) > 1 else 0.0
        R = np.array(rows)
        res[role] = {"frames": len(rows),
                     "shield_to_body_clearance_min_cm": round(R[:, 0].min() * 100, 2),
                     "body_verts_inside_shield_max": int(R[:, 5].max()),
                     "spear_to_body_clearance_min_cm": round(R[:, 1].min() * 100, 2),
                     "body_verts_inside_spear_max": int(R[:, 6].max()),
                     "fist_centre_to_shaft_axis_cm": [round(R[:, 2].min() * 100, 2), round(R[:, 2].max() * 100, 2)],
                     "body_lowest_cm": [round(R[:, 3].min() * 100, 1), round(R[:, 3].max() * 100, 1)],
                     "weapon_lowest_cm": round(R[:, 4].min() * 100, 1),
                     "spear_tip_speed_max_mps": round(spd(tips), 2), "spear_tip_jitter_max_cm": round(_hf(tips) * 100, 2),
                     "shield_top_speed_max_mps": round(spd(tops), 2), "shield_top_jitter_max_cm": round(_hf(tops) * 100, 2),
                     "tip_path": tips.round(3).tolist() if role in AUTHORED else None}
        log("v3 check", role, {k: v for k, v in res[role].items() if k != "tip_path"})
    tgt.animation_data.action = None
    bpy.context.scene.frame_set(0)
    return res


UPRIGHT_K = float(__import__("os").environ.get("V3_SHIELD_UPRIGHT", "0.85"))


def upright_shield(tgt, actions, log, roles=("run", "walk"), k=UPRIGHT_K, max_deg=70):
    """2026-12-16 side-view check: the locked shield arm follows the run's forward torso lean, so the pavise tipped
    40-60 deg forward and read as a flat ramp from the game camera. Per frame, swing the whole shield arm about the
    shoulder so the shield's long axis returns (fraction k) toward world-up. Clearance is restored later by body_guard."""
    if k <= 0:
        return {}
    fa = tgt.data.bones["mixamorig:LeftForeArm"]
    up_rest_local = fa.matrix_local.to_3x3().inverted() @ Vector((0, 0, 1))      # shield vertical in the modelled pose
    W3 = tgt.matrix_world.to_3x3()
    up_arm = (W3.inverted() @ Vector((0, 0, 1))).normalized()                    # world up in armature space
    res = {}
    for role in roles:
        act = actions.get(role)
        if act is None:
            continue
        _use(tgt, act)
        f0, f1 = (int(round(x)) for x in act.frame_range)
        ua = tgt.pose.bones["mixamorig:LeftArm"]
        quats = []
        tilt0 = []; tilt1 = []
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            fpb = tgt.pose.bones["mixamorig:LeftForeArm"]
            cur = (fpb.matrix.to_3x3() @ up_rest_local).normalized()
            ang = cur.angle(up_arm)
            tilt0.append(math.degrees(ang))
            C = cur.rotation_difference(up_arm)
            C = Quaternion().slerp(C, k)
            if math.degrees(C.angle) > max_deg:
                C = Quaternion(C.axis, math.radians(max_deg))
            M = ua.matrix.copy()
            h = M.translation.copy()
            R = C.to_matrix().to_4x4()
            Mn = Matrix.Translation(h) @ R @ Matrix.Translation(-h) @ M
            pm = ua.parent.matrix if ua.parent else Matrix.Identity(4)
            rest_rel = (ua.parent.bone.matrix_local.inverted() @ ua.bone.matrix_local) if ua.parent else ua.bone.matrix_local
            basis = rest_rel.inverted() @ pm.inverted() @ Mn
            q = basis.to_quaternion()
            if quats and q.dot(quats[-1][1]) < 0:
                q.negate()
            quats.append((f, q))
        for f, q in quats:
            ua.rotation_quaternion = q
            ua.keyframe_insert("rotation_quaternion", frame=f, group=ua.name)
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            cur = (tgt.pose.bones["mixamorig:LeftForeArm"].matrix.to_3x3() @ up_rest_local).normalized()
            tilt1.append(math.degrees(cur.angle(up_arm)))
        res[role] = {"tilt_before_max_deg": round(max(tilt0), 1), "tilt_after_max_deg": round(max(tilt1), 1)}
        log("v3 upright shield", role, res[role])
    tgt.animation_data.action = None
    bpy.context.scene.frame_set(0)
    return res


def carry_quat(tgt, deg):
    """LeftArm local rotation that swings the shield arm OUT from the body by deg (about the forward axis)"""
    r = tgt.data.bones["mixamorig:LeftArm"].matrix_local.to_3x3()
    R = Matrix.Rotation(math.radians(deg), 3, Vector((0, 1, 0)))     # negative deg = the left arm swings outward (Blender: -Y forward)
    return (r.inverted() @ R @ r).to_quaternion()


# ------------------------------------------------------------------------------------------------ v5a (2026-12-17)
STRIKE_AXIS = {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, -1), "cast_a2": (1, -1), "cast_a3": (2, -1), "cast_ult": (2, 1)}


def _tip_path(tgt, body, act, idx):
    dg = bpy.context.evaluated_depsgraph_get(); _use(tgt, act)
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1]); out = []
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        ob = body.evaluated_get(dg); me = ob.to_mesh(); out.append(np.array(me.vertices[idx].co[:])); ob.to_mesh_clear()
    return f0, f1, np.array(out)


def _strike_frame(t, ax, sg):
    """the same rule as tools/timing_table.py: first frame completing 95 % of the strike travel in the first 70 %"""
    n = len(t) - 1; w = int(round(0.7 * n)); s = sg * t[:, ax]
    lo = int(np.argmin(s[:w])); hi = lo + int(np.argmax(s[lo:w + 1]))
    return next(i for i in range(lo, hi + 1) if s[i] - s[lo] >= 0.95 * (s[hi] - s[lo])), n


def retime(tgt, body, actions, seg, log):
    """the game puts the impact at 40 % of an attack / cast clip. Where the authored spear strike completes more than
    half a frame off that point (measured: cast_a3 +4 frames on ardit_v5a, the attacks -1), the WHOLE clip (every
    channel) is time-warped piecewise-linearly so the strike frame lands on 0.4 n; clip length is unchanged."""
    out = {}
    for role, (ax, sg) in STRIKE_AXIS.items():
        if role not in actions:
            continue
        act = actions[role]
        f0, f1, t = _tip_path(tgt, body, act, seg["tip"])
        k, n = _strike_frame(t, ax, sg); kt = 0.4 * n
        if abs(k - kt) < 0.5:
            out[role] = {"strike_frame": k, "moved": 0}; continue
        # pick the source frame ks mapped onto 0.4 n by trying the warp on the measured tip path (a slow tail after the
        # key - cast_a3 - moves the measured strike when warped, so k itself is not the right source frame)
        def warp(ks):
            return lambda f: f * ks / kt if f <= kt else ks + (f - kt) * (n - ks) / (n - kt)

        def tip_at(gf):
            x = [gf(i) for i in range(n + 1)]
            return np.stack([np.interp(x, np.arange(n + 1), t[:, c]) for c in range(3)], axis=1)
        cands = []
        for ks in np.arange(1.0, n - 1.0, 0.25):
            kk, _ = _strike_frame(tip_at(warp(ks)), ax, sg)
            cands.append((abs(kk - kt), abs(ks - k), float(ks), kk))
        err, _, ks, kk = min(cands)
        if err >= 1.0:
            out[role] = {"strike_frame": k, "moved": 0, "no_warp_within_one_frame": True}; continue
        g = warp(ks)
        for fc in _fcurves(act):
            vals = [fc.evaluate(f0 + g(i)) for i in range(n + 1)]
            kp = fc.keyframe_points; kp.clear(); kp.add(n + 1)
            for i, v in enumerate(vals):
                kp[i].co = (f0 + i, v); kp[i].interpolation = "LINEAR"
            fc.update()
        _, _, t2 = _tip_path(tgt, body, act, seg["tip"])
        k2, _ = _strike_frame(t2, ax, sg)
        out[role] = {"strike_frame_before": k, "target": round(kt, 1), "source_frame": ks, "predicted": kk, "strike_frame_after": k2}
    tgt.animation_data.action = None
    log("v5a strike retime:", out)
    return out


def death_clear(tgt, body, act, seg, log, min_d=0.03):
    """death: the floor guard lifts the pavise off the floor by swinging the shield arm, which lays it ON the fallen
    body (ardit_v5a: 120 body verts inside). Here one search per frame keeps BOTH: every shield + left-arm vertex
    >= 0 above the floor and the shield >= min_d from the rest of the body (a rigid swing of the arm about the
    shoulder, one axis + sign for the clip, dilated + smoothed like the other guards), then keyed."""
    from mathutils.kdtree import KDTree
    # runs after bl_build renamed the bones to the game rig (mixamorig:LeftArm -> upper_arm.L, Spine2 -> chest)
    ARM = "mixamorig:LeftArm" if "mixamorig:LeftArm" in tgt.pose.bones else "upper_arm.L"
    CH = next(n for n in ("mixamorig:Spine2", "mixamorig:Spine", "chest", "spine") if n in tgt.pose.bones)

    def chest_axes():
        R = tgt.pose.bones[CH].matrix.to_3x3() @ tgt.data.bones[CH].matrix_local.to_3x3().inverted()
        return R @ Vector((-1, 0, 0)), R @ Vector((0, -1, 0))
    dg = bpy.context.evaluated_depsgraph_get(); _use(tgt, act)
    sh, la = seg["shield"], seg["larm"]
    others = ~(sh | seg["spear"] | la)
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1]); frames = list(range(f0, f1 + 1))
    data = []
    for f in frames:
        bpy.context.scene.frame_set(f)
        ob = body.evaluated_get(dg); me = ob.to_mesh()
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear(); co = co.reshape(-1, 3)
        W = co[sh][::2]; A = co[la][::2]; O = co[others]
        lo, hi = W.min(0) - 0.6, W.max(0) + 0.6; O = O[np.all((O > lo) & (O < hi), axis=1)]
        kd = KDTree(max(1, len(O)))
        for i, v in enumerate(O):
            kd.insert(Vector(v), i)
        kd.balance()
        rt, fw = chest_axes()
        data.append((W, A, np.array(tgt.pose.bones[ARM].head), kd, len(O), (rt.copy(), fw.copy())))

    def ok(W, A, S, kd, nO, R):
        Wr = (W - S) @ R.T + S; Ar = (A - S) @ R.T + S
        if Wr[:, 2].min() < 0.0 or Ar[:, 2].min() < 0.0:
            return False
        return nO == 0 or min(kd.find(Vector(w))[2] for w in Wr[::3]) >= min_d
    best = None
    for axk in (0, 1):
        for sgn in (1, -1):
            angs = []
            for W, A, S, kd, nO, axes in data:
                a_ok = 90
                for ang in range(0, 91, 2):
                    R = np.array(Matrix.Rotation(math.radians(sgn * ang), 3, axes[axk]))
                    if ok(W, A, S, kd, nO, R):
                        a_ok = ang; break
                angs.append(a_ok)
            sc = (max(angs), sum(angs))
            if best is None or sc < best[0]:
                best = (sc, axk, sgn, angs)
    _, axk, sgn, angs = best
    a = np.array(angs, float)
    a = np.array([a[max(0, i - 3):i + 4].max() for i in range(len(a))])
    k = np.exp(-0.5 * (np.arange(-4, 5) / 2.0) ** 2); k /= k.sum()
    a = np.maximum(np.convolve(np.pad(a, 4, mode="edge"), k, mode="valid"), np.array(angs, float))
    pb = tgt.pose.bones[ARM]; base = []
    for f in frames:
        bpy.context.scene.frame_set(f); base.append(pb.rotation_quaternion.copy())
    for f, q, ang in zip(frames, base, a):
        bpy.context.scene.frame_set(f)
        pb.rotation_quaternion = q; bpy.context.view_layer.update()
        rt, fw = chest_axes()
        _rot_about(pb, pb.head.copy(), Matrix.Rotation(math.radians(sgn * ang), 3, rt if axk else fw))
        pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
    tgt.animation_data.action = None
    r = {"axis": "chest_right" if axk else "chest_forward", "sign": sgn, "max_swing_deg": round(float(a.max()), 1),
         "unsolved_frames": int(sum(1 for x in angs if x >= 90))}
    log("v5a death shield clear:", r)
    return r


def death_drop(tgt, body, act, seg, log, actions=None, min_d=0.03):
    """death (v5a, 2026-12-17): a strapped pavise cannot both stay on the arm and stay out of a fallen body and the
    floor (the arm-swing search above left 5 frames unsolved). So the pavise gets its own bone x_pavise under forearm.L
    (every other clip leaves it at rest = strapped as before) and in death it lets go as the body falls and lands
    FLAT on the floor beside the body, on the side it was carried. Returns the measured per-frame shield check."""
    from mathutils.kdtree import KDTree
    sh = seg.get("shield_all", seg["shield"]); idx = np.nonzero(sh)[0].tolist()
    P0 = _co(body); C0 = Vector(P0[sh].mean(axis=0))
    w3, E = np.linalg.eigh(np.cov((P0[sh] - P0[sh].mean(axis=0)).T))
    thin, longax = Vector(E[:, 0]), Vector(E[:, 2])
    thick = float(np.ptp((P0[sh] - P0[sh].mean(axis=0)) @ E[:, 0]))
    mid = float(np.ptp((P0[sh] - P0[sh].mean(axis=0)) @ E[:, 1]))
    FA = "forearm.L" if "forearm.L" in tgt.data.bones else "mixamorig:LeftForeArm"
    HIPS = "hips" if "hips" in tgt.data.bones else "mixamorig:Hips"
    wi = tgt.matrix_world.inverted()
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="EDIT")
    eb = tgt.data.edit_bones.new("x_pavise"); eb.head = wi @ C0; eb.tail = wi @ (C0 + Vector((0, 0, 0.12)))
    eb.parent = tgt.data.edit_bones[FA]; eb.use_deform = True; eb.use_connect = False
    bpy.ops.object.mode_set(mode="POSE")
    for g in body.vertex_groups:
        g.remove(idx)
    body.vertex_groups.new(name="x_pavise").add(idx, 1.0, "REPLACE")
    pb = tgt.pose.bones["x_pavise"]; pb.rotation_mode = "QUATERNION"
    _use(tgt, act)
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1]); frames = list(range(f0, f1 + 1))
    dg = bpy.context.evaluated_depsgraph_get()
    others = ~(sh | seg["spear"])

    def posed():
        ob = body.evaluated_get(dg); me = ob.to_mesh()
        co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear()
        return co.reshape(-1, 3)
    # attached matrices + hips height per frame; final body footprint
    att, hz = [], []
    for f in frames:
        bpy.context.scene.frame_set(f); att.append(pb.matrix.copy()); hz.append(tgt.pose.bones[HIPS].head.z)
    co = posed(); B = co[others]
    c = B.mean(axis=0); side = np.array(att[-1].translation[:]) - c; side[2] = 0
    side = side / (np.linalg.norm(side) + 1e-9) if np.linalg.norm(side) > 1e-3 else np.array([1.0, 0, 0])
    reach = float(((B - c) @ side).max())
    tgt_c = c + side * (reach + 0.5 * mid + 0.10); tgt_c[2] = 0.5 * thick + 0.01
    # dropped orientation: the face normal (thin) up, the long axis along the body (perpendicular to side)
    along = np.cross([0, 0, 1.0], side)
    Rrest = att[0].to_3x3().normalized()                          # bone frame at rest-ish (frame 0)
    rest_basis = Matrix((longax, thin.cross(longax).normalized(), thin)).transposed()
    up_ = Vector((0, 0, 1)); al = Vector(along).normalized()
    want = Matrix((al, up_.cross(al).normalized(), up_)).transposed()   # same handedness as rest_basis (third x first)
    Rd = want @ rest_basis.inverted() @ tgt.data.bones["x_pavise"].matrix_local.to_3x3().normalized()
    D = Rd.to_4x4(); D.translation = Vector(tgt_c)
    # the drop starts when the hips have come down 8 %, lands over 10 frames
    h0 = hz[0]; s0 = next((i for i, h in enumerate(hz) if h < 0.92 * h0), len(frames) - 11)
    for i, f in enumerate(frames):
        bpy.context.scene.frame_set(f)
        u = _smooth((i - s0) / 10.0)
        A = att[i]; q = A.to_quaternion().slerp(D.to_quaternion(), u)
        p = A.translation.lerp(D.translation, u)
        if 0 < u < 1:
            p.z += 0.15 * math.sin(math.pi * u) * (1 - u)        # a small hop off the arm, no pop through the floor
        M = q.to_matrix().to_4x4(); M.translation = p
        if u > 0:
            # rigid pavise at M: keep it >= 0.5 cm above the floor and >= min_d off this frame's body (push out + up)
            Mr = tgt.data.bones["x_pavise"].matrix_local.inverted()
            Wr = np.array([(M @ Mr @ Vector(v))[:] for v in P0[sh][::4]])
            pb.matrix = att[i]; bpy.context.view_layer.update()   # body pose of this frame (the pavise does not matter)
            Bf = posed()[~(sh | seg["spear"] | seg["larm"])]
            kdb = KDTree(len(Bf))
            for j, v in enumerate(Bf): kdb.insert(Vector(v), j)
            kdb.balance()
            for _ in range(30):
                lift = max(0.0, 0.005 - float(Wr[:, 2].min()))
                gap = min(kdb.find(Vector(w))[2] for w in Wr[::3])
                if lift <= 0 and gap >= min_d:
                    break
                dv = np.array([0, 0, lift]) + (side * 0.02 if gap < min_d else 0)
                Wr = Wr + dv; M.translation = M.translation + Vector(dv)
        pb.matrix = M; bpy.context.view_layer.update()
        pb.keyframe_insert("location", frame=f, group="x_pavise"); pb.keyframe_insert("rotation_quaternion", frame=f, group="x_pavise")
    # honest check on the posed mesh: body (minus the left arm) vs the pavise, and the pavise vs the floor
    rows = []
    oth = ~(sh | seg["spear"] | seg["larm"])
    for f in frames:
        bpy.context.scene.frame_set(f); co = posed()
        W = co[sh]; O = co[oth]
        kd = KDTree(len(W))
        for j, v in enumerate(W): kd.insert(Vector(v), j)
        kd.balance()
        lo, hi = W.min(0) - 0.05, W.max(0) + 0.05
        Oc = O[np.all((O > lo) & (O < hi), axis=1)]
        d = min((kd.find(Vector(v))[2] for v in Oc), default=0.5)
        rows.append((d, float(W[:, 2].min())))
    # every other clip: the pavise bone keyed at rest (strapped), or an unkeyed bone keeps the death clip's last pose
    for role, a2 in (actions or {}).items():
        if a2 is act:
            continue
        _use(tgt, a2)
        for f in (int(a2.frame_range[0]), int(a2.frame_range[1])):
            bpy.context.scene.frame_set(f)
            pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
            pb.keyframe_insert("location", frame=f, group="x_pavise"); pb.keyframe_insert("rotation_quaternion", frame=f, group="x_pavise")
    pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.ops.object.mode_set(mode="OBJECT")
    tgt.animation_data.action = None
    r = {"drop_start_frame": s0, "landing_offset_m": round(reach + 0.5 * mid + 0.10, 3),
         "shield_to_body_vertex_gap_min_cm": round(min(x[0] for x in rows) * 100, 2),
         "frames_with_body_within_1cm_of_pavise_vertices": sum(1 for x in rows if x[0] < 0.01),
         "pavise_lowest_cm": round(min(x[1] for x in rows) * 100, 1)}
    log("v5a death pavise drop:", r)
    return r
