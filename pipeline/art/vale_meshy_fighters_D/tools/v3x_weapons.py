"""v3x (2026-12-16): the Ardit v3 method for ONE hand-held weapon built into the Meshy mesh, configured per fighter.
Lisvel (archer): an ash longbow in the LEFT hand. Dunsom (caster): a chunky crook with a lantern in the RIGHT hand.
Same interface as v3_weapons.py (bl_build.py picks this module when the Meshy source is in CFG), so Ardit's own
pipeline is untouched. Blender world frame: -Y forward, +Z up, the character's right hand at -X.

segment()       : scale the body (head bone to the old model's head height), find the weapon (mesh islands), skin the
                  weapon + fist 100 % to the hand (rigid), slide the crook up through the fist (Dunsom), bring the
                  weapon arm in / up by parallel translation (weapon keeps its orientation), pick the accent faces
thrusts()       : author the weapon clips: wrist IK + weapon orientation per key on top of the base body clip, the free
                  arm authored where the clip needs it (Lisvel's draw hand); every strike / release keyed at u = 0.40
lock_arms()     : the weapon arm is held at its carry pose in every clip that is not authored
upright_shield(): keeps the weapon upright in run / walk (the torso lean tips a held weapon)
floor_guard / body_guard / measure : as v3_weapons, generic over the weapon (BVH + inside parity in the hand frame)
"""
import math, os
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
import v3_weapons as V3   # shared helpers (no Ardit state is touched)
from v3_weapons import _co, _fcurves, _remove_bones, _trim, _use, _rot_about, _smooth, _hf, _axes, _clear, _inside

F, RT, UP = Vector((0, -1, 0)), Vector((-1, 0, 0)), Vector((0, 0, 1))
STRIKE = 0.40
SK = STRIKE + 0.02
CFG = {
    "lisvel_v3": {"side": "L", "head_z": 1.72, "kind": "bow", "min_z": 0.20, "arm_clear": 0.035,
                  # visor only (2026-12-16 halo round): min_v 0.75 also took the cream hat (texel V 0.77-0.88, measured
                  # in 2.5 cm height bands above the Head bone); the glowing visor texels are V > 0.9 (dz 0.05-0.125 m)
                  "accent": {"region": "head_front", "rgb": (1.0, 0.92, 0.70), "tol": 0.30, "min_v": 0.92}},
    "dunsom_v3": {"side": "R", "head_z": 1.68, "kind": "crook", "min_z": 0.12, "arm_clear": 0.035,
                  "accent": {"region": "lantern", "rgb": (1.0, 0.80, 0.35), "tol": 0.35, "min_v": 0.70}},
    # fighters_D (2026-12-17): Vashil, a 0.85 m bell rod in the RIGHT fist (separate Meshy prop, bl_prop_v5.py, material
    # prop_rod); the bell ring above the hood is part of the body mesh and is made rigid on the head (head_rigid_above);
    # accent = the violet glass visor band
    "vashil_v5a": {"side": "R", "head_z": 1.64, "kind": "rod", "min_z": 0.30, "arm_clear": 0.035, "head_rigid_above": 0.20,
                   "accent": {"region": "head_front", "rgb": (0.78, 0.66, 1.0), "tol": 0.32, "min_v": 0.80}},
    # 2026-12-18 Tunlan: a 0.95 m lantern-staff in the RIGHT fist (bl_prop_v5.py, material prop_lamp), lantern up; the
    # wide lampshade hat is made rigid on the head (head_rigid_above, set from the mesh); accent = the glowing lantern
    "tunlan_v5a": {"side": "R", "head_z": 1.526, "kind": "rod", "min_z": 0.20, "arm_clear": 0.035,
                   "head_rigid_above": float(os.environ.get("HAT_ABOVE", "0.085")), "lamp_sockets": True,
                   "upright_carry": float(os.environ.get("UPRIGHT_CARRY", "8")),
                   "accent": {"region": "prop_top", "rgb": (1.0, 0.72, 0.30), "tol": 0.35, "min_v": 0.70}},
    # 2026-12-18 Rishal: TWO reverse-grip glass knives (tools/bl_prop_dual.py: materials prop_knife_r / prop_knife_l),
    # each rigid on its own hand. The right knife is the primary weapon (catalog weapon = prop.R); the left one is the
    # "dual" second weapon: segmented, authored (free-arm keys carry a knife orientation), guarded and measured the same
    # way. Arms are NOT locked to a carry pose (a dual-knife runner swings both arms; the guards clear the blades) and the
    # authored clips start / end on the base clip's own arm pose (carry_from_base). Crest + visor rigid on the head.
    "rishal_v5a": {"side": "R", "head_z": 1.549, "kind": "knife", "min_z": 0.20, "arm_clear": 0.035, "dual": True,
                   "lock": False, "upright": False, "carry_from_base": True,
                   "head_rigid_above": float(os.environ.get("CREST_ABOVE", "0.09")),
                   "accent": {"region": "head_front", "rgb": (0.95, 0.45, 0.60), "tol": 0.38, "min_v": 0.60}},
}
SRC = None
C = None


# v4 (BUILD_SPEC_2026-12-16): a re-made fighter keeps its v3 weapon method, clips and tuning (same weapon, same hand)
ALIAS = {"dunsom_v4": "dunsom_v3", "dunsom_v4b": "dunsom_v3", "dunsom_v4a": "dunsom_v3", "lisvel_v5a": "lisvel_v3"}


GEO = False   # v4b: segment the weapon by geometry (see _weapon_mask)
PROPMAT = False   # v4a: the weapon is the separate prop joined by tools/bl_prop_a.py (material "lampstaff")


def setup(src):
    global SRC, C, GEO, PROPMAT, AUTH
    SRC = ALIAS.get(src, src); C = CFG[SRC]
    if src == "lisvel_v5a":
        AUTH = dict(AUTH); AUTH["lisvel_v3"] = _lisvel_v5_auth(AUTH["lisvel_v3"])
    GEO = src == "dunsom_v4b"
    PROPMAT = src in ("dunsom_v4a", "lisvel_v5a") or src in CFG and src.endswith("_v5a")   # v5a: tools/bl_prop_v5.py joins the prop as material prop_*
    if C.get("dual"):
        GROUND_WHOLE.add("cast_a3")      # Rishal's Feint: an authored spring backward (airborne legs), one offset per clip


def _prop_mask(body, only=None):
    mi = {i for i, m in enumerate(body.data.materials) if m and (
        (m.name.startswith(only) if only else (m.name.startswith("lampstaff") or m.name.startswith("prop_"))))}
    m = np.zeros(len(body.data.vertices), bool)
    for p in body.data.polygons:
        if p.material_index in mi:
            m[list(p.vertices)] = True
    return m


def _side_names(side):
    nm = "Left" if side == "L" else "Right"
    return ["mixamorig:%s%s" % (nm, k) for k in ("Shoulder", "Arm", "ForeArm", "Hand")]


def W_CHAIN():
    return _side_names(C["side"])


def FREE_CHAIN():
    return _side_names("R" if C["side"] == "L" else "L")


def _out():   # world direction pointing OUT of the weapon side
    return Vector((1, 0, 0)) if C["side"] == "L" else Vector((-1, 0, 0))


# ------------------------------------------------------------------------------------------------ segmentation
def _islands(body):
    bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
    seen = np.zeros(len(bm.verts), bool); out = []
    for v in bm.verts:
        if seen[v.index]:
            continue
        st = [v]; seen[v.index] = True; ids = []
        while st:
            x = st.pop(); ids.append(x.index)
            for e in x.link_edges:
                w = e.other_vert(x)
                if not seen[w.index]:
                    seen[w.index] = True; st.append(w)
        out.append(np.array(ids))
    bm.free()
    return out


def _dom(body):
    gn = {g.index: g.name for g in body.vertex_groups}
    return np.array([gn[max(v.groups, key=lambda g: g.weight).group] if len(v.groups) else "" for v in body.data.vertices])


def _scale_all(tgt, body, s):
    body.data.transform(Matrix.Scale(s, 4)); body.data.update()
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in tgt.data.edit_bones:
        eb.head = eb.head * s; eb.tail = eb.tail * s
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()


def _set_co(body, P):
    mw_inv = np.linalg.inv(np.array(body.matrix_world))
    L = P @ mw_inv[:3, :3].T + mw_inv[:3, 3]
    body.data.vertices.foreach_set("co", L.astype(np.float32).ravel()); body.data.update()


def _weapon_mask(P, isl, sgn, hand, log, dom=None):
    """islands that belong to the weapon: on the weapon side of the hand line and either long (limb / shaft / string)
    or hanging below the fist (Dunsom's lantern + peg); the fist itself is found separately (past the wrist)"""
    m = np.zeros(len(P), bool)
    if GEO:
        # v4b (Meshy Remesh output): one welded shell, the glTF islands are only UV charts, so islands cannot find the
        # weapon. Measured on the rig (2026-12-16): every staff vertex is > 0.40 m out on the weapon side (shaft x
        # 0.45-0.68 m from z 0 to the hook top 2.0 m) and no body part but the weapon hand reaches past 0.40 m (hat brim
        # 0.31, the weapon forearm 0.44 at the wrist). Outside the fist band that is the staff; inside the band only
        # the shaft past the fist centre (the fist itself is made rigid to the hand by segment())
        xs = sgn * P[:, 0]; s_ = C["_s"]; band = np.abs(P[:, 2] - hand.z) < 0.12 * s_
        m = (xs >= 0.40 * s_) & (~band | (xs >= sgn * hand.x + 0.05 * s_))
        log("v3x weapon by geometry (v4b): %d verts" % int(m.sum()))
        return m
    for ids in isl:
        c = P[ids]
        xs = sgn * c[:, 0]
        zspan = c[:, 2].max() - c[:, 2].min()
        if C["kind"] == "bow":
            ok = xs.min() >= 0.42 * C["_s"]
        else:
            # Meshy weighted the crook to its own aux bones (Bone_0xx: hook, lantern, peg) and the ferrule to the toe:
            # an island out on the weapon side whose dominant group is one of those is weapon (the finger chains are
            # Bone_0xx too: they become rigid on the hand with it, which is what the closed fist needs)
            d = dom[ids]
            u, n = np.unique(d, return_counts=True); top = u[np.argmax(n)]
            aux = top.startswith("Bone_") or "ToeBase" in top
            # (b4: the crook is a double shell; the inner shell's x min sat at exactly the old 0.40 threshold, so half
            # of it stayed on Bone_049 / the toe and drew a second crook in every clip)
            ok = (xs.min() >= 0.30 * C["_s"] and zspan > 0.45 * C["_s"]) or (xs.min() >= 0.34 * C["_s"] and aux)
        if ok:
            m[ids] = True
    return m


def _accent_faces(body, region, rgb, tol, min_v):
    """faces in region whose texel colour (at the face's mean UV) is near rgb (sRGB 0-1) and bright"""
    # base colour image per material (v4a: the prop has its own material + texture)
    def base_img(mat):
        for nd in mat.node_tree.nodes:
            if nd.type == "BSDF_PRINCIPLED":
                for l in nd.inputs["Base Color"].links:
                    if l.from_node.type == "TEX_IMAGE" and l.from_node.image:
                        return l.from_node.image
        return next((nd.image for nd in mat.node_tree.nodes if nd.type == "TEX_IMAGE" and nd.image), None)
    pxs = {}
    for mi, mat in enumerate(body.data.materials):
        img = base_img(mat) if mat else None
        if img is not None:
            w_, h_ = img.size
            px = np.empty(w_ * h_ * 4, np.float32); img.pixels.foreach_get(px)
            pxs[mi] = (px.reshape(h_, w_, 4)[:, :, :3], w_, h_)
    if not pxs:
        return np.zeros(len(body.data.vertices), bool), 0
    uv = body.data.uv_layers.active.data
    out = np.zeros(len(body.data.vertices), bool); n = 0
    target = np.array(rgb)
    for poly in body.data.polygons:
        if not all(region[v] for v in poly.vertices):
            continue
        if poly.material_index not in pxs:
            continue
        px, w, h = pxs[poly.material_index]
        u = np.mean([uv[li].uv[:] for li in poly.loop_indices], axis=0)
        x = int(min(w - 1, max(0, u[0] * w))); y = int(min(h - 1, max(0, u[1] * h)))
        c = px[y, x]
        if c.max() >= min_v and np.linalg.norm(c - target) <= tol:
            for v in poly.vertices:
                out[v] = True
            n += 1
    return out, n


ELBOW_AT = 0.53     # upper arm share of shoulder->wrist (Mixamo / human proportion ~0.52-0.55)


def repair_forearms(tgt, body, log):
    """Meshy's auto-rig gave Lisvel NO forearm bones (Arm -> Hand: the elbow cannot bend, every Mixamo clip would swing
    a rigid stick arm). Insert mixamorig:<Side>ForeArm at the elbow (ELBOW_AT along shoulder -> wrist, the A-pose arm is
    straight) and split the upper-arm weights across it with a 10 cm smoothstep blend at the elbow."""
    added = []
    for side in ("Left", "Right"):
        an, fn, hn = ("mixamorig:%s%s" % (side, k) for k in ("Arm", "ForeArm", "Hand"))
        if fn in tgt.data.bones or an not in tgt.data.bones or hn not in tgt.data.bones:
            continue
        bpy.context.view_layer.objects.active = tgt
        bpy.ops.object.mode_set(mode="EDIT")
        eb = tgt.data.edit_bones
        a, h = eb[an], eb[hn]
        S = a.head.copy(); Wr = h.head.copy()
        E = S.lerp(Wr, ELBOW_AT)
        roll = a.roll
        a.tail = E
        fa = eb.new(fn); fa.head = E; fa.tail = Wr; fa.roll = roll; fa.parent = a; fa.use_connect = True
        h.use_connect = False; h.parent = fa
        bpy.ops.object.mode_set(mode="OBJECT")
        # weights: every vertex carrying upper-arm weight is split by its position along shoulder -> wrist
        mw = np.array(body.matrix_world)
        S_, W_ = np.array(tgt.matrix_world @ S), np.array(tgt.matrix_world @ Wr)
        L = np.linalg.norm(W_ - S_); u = (W_ - S_) / L
        ga = body.vertex_groups[an]; gf = body.vertex_groups.get(fn) or body.vertex_groups.new(name=fn)
        moved = 0
        for v in body.data.vertices:
            w = next((g.weight for g in v.groups if g.group == ga.index), 0.0)
            if w <= 0:
                continue
            p = mw[:3, :3] @ np.array(v.co) + mw[:3, 3]
            d = float((p - S_) @ u) - ELBOW_AT * L
            k = max(0.0, min(1.0, (d + 0.05) / 0.10)); k = k * k * (3 - 2 * k)
            if k <= 0:
                continue
            ga.add([v.index], w * (1 - k), "REPLACE")
            gf.add([v.index], w * k, "REPLACE")
            moved += 1
        added.append((side, round(L, 3), moved))
    bpy.context.view_layer.update()
    if added:
        log("v3x rig repair: forearm bones inserted (side, shoulder->wrist m, vertices re-weighted):", added)
    return added


def segment(tgt, body, log):
    sgn = 1 if C["side"] == "L" else -1
    C["_repair"] = repair_forearms(tgt, body, log)
    B = tgt.data.bones
    head0 = (tgt.matrix_world @ B["mixamorig:Head"].head_local).z
    s = C["head_z"] / head0
    assert tgt.matrix_world.translation.length < 1e-4 and body.matrix_world.translation.length < 1e-4
    _scale_all(tgt, body, s)
    C["_s"] = s
    P = _co(body)
    hand_b, fore_b = W_CHAIN()[3], W_CHAIN()[2]
    hand = tgt.matrix_world @ B[hand_b].head_local
    elbow = tgt.matrix_world @ B[fore_b].head_local
    isl = _islands(body)
    weaponL = None
    if PROPMAT and C.get("dual"):
        weapon = _prop_mask(body, "prop_knife_r"); weaponL = _prop_mask(body, "prop_knife_l")
        log("v3x dual knives: right %d verts, left %d verts" % (int(weapon.sum()), int(weaponL.sum())))
    elif PROPMAT:
        weapon = _prop_mask(body)
        log("v3x weapon = separate prop (material lampstaff): %d verts" % int(weapon.sum()))
    else:
        weapon = _weapon_mask(P, isl, sgn, hand, log, _dom(body))
    # fist: everything past the wrist close to it (Meshy weights the bow / crook partly to the head, legs and toes,
    # and the crook's lantern to a finger chain: all of it becomes rigid on the hand)
    wr = np.array(hand); el = np.array(elbow)
    fdir = (wr - el) / np.linalg.norm(wr - el)
    fist = ((P - wr) @ fdir > -0.03) & (np.linalg.norm(P - wr, axis=1) < 0.22 * s) & (sgn * P[:, 0] > sgn * wr[0] - 0.12) & ~weapon
    # (b5) Meshy's aux bones under the weapon forearm / hand (Dunsom: Bone_019-050, the finger chains around the
    # shaft): their channels are dropped (fingers keep the modelled fist), so any vertex carrying >= 25 % weight on
    # them stayed glued to the forearm while the hand + crook turned (measured: x_aux047/048 vertices inside the crook
    # in attack2 / casts, and the body guard swung the idle arm 17 deg trying to clear them). They join the rigid fist.
    def under(bn, anc):
        b = B[bn].parent
        while b is not None:
            if b.name in anc:
                return True
            b = b.parent
        return False
    aux = {b.name for b in B if b.name.startswith("Bone_") and under(b.name, {fore_b, hand_b})}
    if aux:
        gi = {g.index for g in body.vertex_groups if g.name in aux}
        wa = np.array([sum(g.weight for g in v.groups if g.group in gi) for v in body.data.vertices])
        extra = (wa >= 0.25) & ~weapon & ~fist & (np.linalg.norm(P - wr, axis=1) < 0.35 * s)
        fist = fist | extra
        log("v3x fist: + %d vertices weighted to the %d aux finger bones under the weapon hand" % (int(extra.sum()), len(aux)))
    rigid = weapon | fist
    rigidL = fistL = None
    if weaponL is not None:
        # the second knife's fist: the same rule on the left hand (past the left wrist, close to it)
        hL = np.array(tgt.matrix_world @ B["mixamorig:LeftHand"].head_local); eL = np.array(tgt.matrix_world @ B["mixamorig:LeftForeArm"].head_local)
        fdL = (hL - eL) / np.linalg.norm(hL - eL)
        fistL = ((P - hL) @ fdL > -0.03) & (np.linalg.norm(P - hL, axis=1) < 0.22 * s) & (P[:, 0] < hL[0] + 0.12) & ~weaponL & ~rigid
        rigidL = weaponL | fistL
        iL = np.nonzero(rigidL)[0].tolist()
        for g in body.vertex_groups:
            g.remove(iL)
        (body.vertex_groups.get("mixamorig:LeftHand") or body.vertex_groups.new(name="mixamorig:LeftHand")).add(iL, 1.0, "REPLACE")
        log("v3x dual: left knife %d + fist %d verts rigid on the left hand" % (int(weaponL.sum()), int(fistL.sum())))
    if C.get("head_rigid_above"):
        # fighters_D: everything above the hood (Vashil's bell ring + its struts) rides the head bone 100 %: Meshy spread
        # the ring's weights over the neck / shoulders, which would bend the ring in every clip
        hz = (tgt.matrix_world @ B["mixamorig:Head"].head_local).z
        ring = (P[:, 2] > hz + C["head_rigid_above"] * s) & ~rigid
        ri = np.nonzero(ring)[0].tolist()
        for g in body.vertex_groups:
            g.remove(ri)
        (body.vertex_groups.get("mixamorig:Head") or body.vertex_groups.new(name="mixamorig:Head")).add(ri, 1.0, "REPLACE")
        C["_halo"] = ring
        log("v3x head-rigid (bell ring): %d verts above %.2f m, centre %s" % (len(ri), hz + C["head_rigid_above"] * s,
            tuple(round(float(x), 3) for x in P[ring].mean(axis=0)) if ring.any() else None))
    idx = np.nonzero(rigid)[0].tolist()
    for g in body.vertex_groups:
        g.remove(idx)
    vg = body.vertex_groups.get(hand_b) or body.vertex_groups.new(name=hand_b)
    vg.add(idx, 1.0, "REPLACE")
    W = P[weapon]
    log("v3x segment %s: scale %.3f (head %.3f -> %.2f m), weapon verts %d, fist verts %d, weapon z %.2f..%.2f" % (
        SRC, s, head0, C["head_z"], int(weapon.sum()), int(fist.sum()), W[:, 2].min(), W[:, 2].max()))
    if GEO and C["kind"] == "crook":
        # v4b (measured 2026-12-16, first build): Meshy modelled the hook curling IN toward the head (rest side
        # +0.98 x) where v3 curled it OUT (-0.95 x); the authored keys hold the hook outward, so every authored clip
        # spun the staff half a turn (cast_a1 top jitter 59 cm vs 7 cm) and swung the hook + lantern through the head
        # (cast_a2 95 head vertices inside). The staff is a rigid prop: turn it half a turn about its own shaft and
        # bring it to v3's shipped length (2.44 -> 2.20 m, uniform about the grip, so the lantern keeps its shape)
        sh = weapon & (P[:, 2] < hand.z - 0.15 * s) & (P[:, 2] > 0.15 * s)
        c0 = P[sh].mean(axis=0); _, _, vt = np.linalg.svd(P[sh] - c0); ax = vt[0] * np.sign(vt[0][2])
        g = c0 + ax * ((hand.z - c0[2]) / ax[2])          # the shaft centre at grip height
        Q = P[weapon] - g
        Q = 2 * np.outer(Q @ ax, ax) - Q                   # 180 deg about the shaft axis
        k = min(1.0, (C.get("staff_len", 2.20)) / (W[:, 2].max() - W[:, 2].min()))
        P[weapon] = g + Q * k
        _set_co(body, P); W = P[weapon]
        log("v3x v4b staff: turned 180 deg about its shaft, scaled %.3f about the grip -> z %.2f..%.2f" % (k, W[:, 2].min(), W[:, 2].max()))
    # Dunsom: the crook butt rested on the floor beside the boot (it hits the swinging leg and the floor); slide the
    # whole crook (shaft, hook, peg, lantern) up through the fist so the butt rides at min_z
    # (2026-12-16 b3: the slide is OFF for Dunsom: the finger islands are weighted to the same aux bones as the crook,
    # so sliding the crook also pulled finger pieces off the fist; the carry lift in _arms_in clears the floor instead)
    if C["kind"] == "crook" and C.get("slide"):
        lo = W[:, 2].min()
        d = max(0.0, C["min_z"] - lo)
        if d > 0:
            # axis of the shaft below the fist
            # the shaft = the long weapon islands only (the lantern hangs below the fist and would skew the fit)
            longi = np.zeros(len(P), bool)
            for ids in isl:
                if weapon[ids[0]] and P[ids, 2].max() - P[ids, 2].min() > 1.0 * s:
                    longi[ids] = True
            pts = P[longi]
            c0 = pts.mean(axis=0); u, sv, vt = np.linalg.svd(pts - c0); ax = vt[0] * np.sign(vt[0][2])
            P[weapon] += ax * (d / ax[2])
            _set_co(body, P)
            log("v3x crook slid up through the fist by %.2f m (butt %.2f -> %.2f m)" % (d / ax[2], lo, lo + d))
    P = _co(body)
    if not C.get("carry_from_base"):
        _arms_in(tgt, body, weapon, fist, log)
    P = _co(body)
    dom = _dom(body)
    side_tag = "Left" if C["side"] == "L" else "Right"
    free_tag = "Right" if C["side"] == "L" else "Left"
    warm = np.array([(side_tag in d and ("ForeArm" in d or "Hand" in d)) for d in dom]) | rigid
    farm = np.array([(free_tag in d and ("ForeArm" in d or "Hand" in d)) or (d.startswith("Bone_")) for d in dom]) & ~rigid
    tip = int(np.argmax(np.where(weapon, P[:, 2], -9)))
    butt = int(np.argmin(np.where(weapon, P[:, 2], 9)))
    KREP = None
    if C["kind"] == "knife":
        # 2026-12-18 Rishal: tip / pommel / cutting edge from the real knife geometry (bl_prop_dual.py measured them on
        # the posed rest: blade direction = out of the little-finger side, edge = the convex side of the curved blade)
        import json as _json
        KREP = _json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "meshy", "rishal_v5a", "prop_attach_report.json")))
        def _kframe(mask, side):
            g = KREP["grips"][side]; bd = np.array(g["blade_dir"]); pr_ = P @ bd
            t_ = int(np.argmax(np.where(mask, pr_, -9))); b_ = int(np.argmin(np.where(mask, pr_, 9)))
            # grip = the handle centre: knife vertices within 2.5 cm of the handle line at the fist
            gc = np.array(g["grip_centre"])
            return t_, b_, Vector(gc), Vector(bd), Vector(g["edge_dir"])
        tip, butt, gripR, bdR, edR = _kframe(weapon, "Right")
    # accent faces
    a = C["accent"]
    if a["region"] == "head_front":
        hd = tgt.matrix_world @ B["mixamorig:Head"].head_local
        reg = (P[:, 2] > hd.z + 0.02) & (P[:, 2] < hd.z + 0.30) & (np.abs(P[:, 0] - hd.x) < 0.16) & (P[:, 1] < hd.y - 0.04) & ~rigid
    elif a["region"] == "prop_top":
        reg = weapon & (P[:, 2] > hand.z + 0.20)      # 2026-12-18 Tunlan: the paper lantern on top of the staff
    elif PROPMAT and SRC == "dunsom_v3":
        reg = weapon & (P[:, 2] > hand.z + 0.25)      # v4a: the lantern hangs from the hook at the TOP of the staff
    else:
        reg = weapon & (P[:, 2] < hand.z - 0.06)
    acc, nacc = _accent_faces(body, reg, a["rgb"], a["tol"], a["min_v"])
    log("v3x accent faces (%s): %d" % (a["region"], nacc))
    rest_w = P[:, 0].max() - P[:, 0].min()
    log("v3x rest footprint: width %.2f m, depth %.2f m, height %.2f m" % (rest_w, P[:, 1].max() - P[:, 1].min(), P[:, 2].max()))
    z = np.zeros(len(P), bool)
    seg = {"spear": weapon, "shield": z, "fist": fist, "rigid": rigid, "spearhead": acc, "tip": tip, "butt": butt,
           "shield_top": tip, "scale": s, "shaft_r": 0.02, "P0": P, "warm": warm, "farm": farm,
           "larm": warm if C["side"] == "L" else farm, "rarm": warm if C["side"] == "R" else farm}
    # weapon rest frame: axis (bottom -> top) and side (the string / the hook, perpendicular to the axis)
    a0 = Vector(P[tip] - P[butt]).normalized()
    if C["kind"] == "bow":
        # 2026-12-17 (owner: "the bow looks backwards"): the string side is where the STRING is, not "the part nearest
        # the body". Measured on the v5 Meshy bow (tools/bl_bow_geom.py): its curve lies in the rest pose's front/back
        # plane (grip 12 cm in front of the tip-to-tip line, string behind it), so "nearest the body" picked the limb's
        # flat face, 90 deg off, and every authored key turned the curve up/down (seen edge-on from the game camera).
        # The string runs tip to tip: the side = from the grip toward the tip line, at grip height.
        mid = weapon & (np.abs(P[:, 2] - hand.z) < 0.10)
        st = _bow_string_point(P, tip, butt, mid)
        n0 = Vector(st) - Vector(P[mid].mean(axis=0))
        seg["string_pt"] = st
    elif C["kind"] == "rod":     # fighters_D: a round rod has no side; its roll reference is the character's forward
        n0 = Vector((0, -1, 0))
    elif C["kind"] == "knife":
        n0 = edR.copy()
    else:
        top = weapon & (P[:, 2] > P[tip, 2] - 0.30 * s)
        n0 = Vector(P[top].mean(axis=0)) - Vector(P[weapon & (P[:, 2] > hand.z + 0.1) & (P[:, 2] < P[tip, 2] - 0.35 * s)].mean(axis=0))
    n0 = (n0 - a0 * n0.dot(a0)).normalized()
    seg["a0"], seg["n0"] = a0, n0
    seg["grip"] = Vector(P[fist].mean(axis=0)) if fist.any() else Vector(hand)
    if C["kind"] == "knife":
        seg["grip"] = gripR
    upright_shield.a0 = a0
    if weaponL is not None:
        tL, bL, gripL, bdL, edL = _kframe(weaponL, "Left")
        aL = Vector(P[tL] - P[bL]).normalized(); nL = (edL - aL * edL.dot(aL)).normalized()
        warmL = np.array([("Left" in d and ("ForeArm" in d or "Hand" in d)) for d in dom]) | rigidL
        seg["L"] = {"spear": weaponL, "shield": z, "fist": fistL, "rigid": rigidL, "spearhead": z, "tip": tL, "butt": bL,
                    "shield_top": tL, "scale": s, "shaft_r": 0.02, "P0": P, "warm": warmL, "farm": warm & ~rigidL,
                    "a0": aL, "n0": nL, "grip": gripL}
        seg["shield"] = weaponL          # the ground step (bl_build _body_min_z) ignores BOTH knives
        log("v3x left knife frame: axis %s side %s grip %s" % (tuple(round(x, 2) for x in aL), tuple(round(x, 2) for x in nL),
            tuple(round(x, 3) for x in gripL)))
    # quiver socket (Lisvel): the right-hip bundle behind the body
    q = (P[:, 0] < -0.12 * s) & (np.abs(P[:, 2] - 0.95 * s) < 0.2 * s) & (P[:, 1] > np.median(P[:, 1])) & ~rigid & ~farm
    seg["quiver"] = Vector(P[q].mean(axis=0)) if q.any() else Vector((-0.2, 0.1, s))
    log("v3x weapon frame: axis %s side %s" % (tuple(round(x, 2) for x in a0), tuple(round(x, 2) for x in n0)))
    return seg



def _bow_string_point(P, tip, butt, mid):
    """the braced string's point at grip height: on the tip-to-tip line (a modelled string lies on it; a bow without
    one still draws from there), level with the grip slice `mid`"""
    a = np.asarray(P[tip], float); b = np.asarray(P[butt], float); g = P[mid].mean(axis=0)
    d = a - b; t = float(np.dot(g - b, d) / np.dot(d, d))
    return b + d * t

def _arms_in(tgt, body, weapon, fist, log):
    """bring the weapon in toward the body and lift it so its lowest point clears min_z: upper arm by a (negative =
    raise), forearm by b; the hand counter-rotates so the weapon keeps its modelled orientation (parallel move).
    Largest inward move that keeps arm_clear to the body (and the hand >= 4 cm off it) and the weapon >= min_z."""
    from mathutils.kdtree import KDTree
    P = _co(body)
    dom = _dom(body)
    def is_arm(d):
        return any(k in d for k in ("Arm", "Hand", "Shoulder")) or d.startswith("Bone_")
    rest = np.array([not is_arm(d) for d in dom]) & ~weapon & ~fist
    kd = KDTree(int(rest.sum()))
    for i, v in enumerate(P[rest]):
        kd.insert(Vector(v), i)
    kd.balance()
    B = tgt.data.bones
    sgn = 1 if C["side"] == "L" else -1
    nm = "Left" if C["side"] == "L" else "Right"
    S = np.array(B["mixamorig:%sArm" % nm].head_local); E = np.array(B["mixamorig:%sForeArm" % nm].head_local)
    H = np.array(B["mixamorig:%sHand" % nm].head_local)
    rig = weapon | fist
    Wv = P[rig][::3]
    UA = P[np.array([d in ("mixamorig:%sArm" % nm, "mixamorig:%sShoulder" % nm) for d in dom]) & ~rig][::2]
    rot = lambda deg: np.array(Matrix.Rotation(math.radians(sgn * deg), 3, Vector((0, 1, 0))))
    # 2026-12-18 (Tunlan): the grip step could only turn the staff to 34 deg off vertical (her A-pose forearm hangs
    # steep); "upright_carry" = residual outward tilt (deg) wanted in the carry: the hand turns about the forward axis at
    # the grip, which bending the forearm up (bb) makes a natural wrist pose; clearances below are tested on the turned staff
    G0 = P[fist].mean(axis=0) if fist.any() else H
    Rfix = np.eye(3); fix_deg = 0.0
    if C.get("upright_carry") is not None:
        Wa = P[weapon]; c_ = Wa.mean(axis=0); _w, _E = np.linalg.eigh(np.cov((Wa - c_).T)); ax = _E[:, -1]
        if ax[2] < 0: ax = -ax
        cur = math.degrees(math.atan2(ax[0], ax[2]))                 # + = top toward +X
        want = math.copysign(C["upright_carry"], cur) if abs(cur) > C["upright_carry"] else cur
        fix_deg = want - cur
        cands = [np.array(Matrix.Rotation(math.radians(s_ * fix_deg), 3, Vector((0, 1, 0)))) for s_ in (1, -1)]
        Rfix = min(cands, key=lambda R_: abs(math.degrees(math.atan2((R_ @ ax)[0], (R_ @ ax)[2])) - want))
        log("v3x upright carry: staff %.1f deg off vertical -> %.1f (hand turned %.1f deg about forward)" % (cur, want, fix_deg))
    Wv = (Wv - G0) @ Rfix.T + G0
    best = None
    lo0 = Wv[:, 2].min()
    for a in range(-30, 40, 3):
        for bb in range(-40, 61, 4):
            E2 = S + rot(a) @ (E - S)
            H2 = E2 + rot(a + bb) @ (H - E)
            d = H2 - H
            Wt = Wv + d
            if Wt[:, 2].min() < min(C["min_z"], lo0 + 0.5):
                continue
            if min(kd.find(Vector(w))[2] for w in Wt[::2]) < C["arm_clear"] or kd.find(Vector(H2))[2] < 0.06:
                continue
            # (b4) the weapon arm's own upper arm turns with a: Lisvel's bow limb sat 2 mm off it (1 vertex inside in
            # the run once the torso moved it); keep >= 2 cm
            Ua = S + (UA - S) @ rot(a).T
            if np.sqrt(((Ua[:, None, :] - Wt[None, ::2, :]) ** 2).sum(-1)).min() < 0.02:
                continue
            gain = -sgn * d[0] + 0.3 * min(0.0, d[2] - (C["min_z"] - lo0))
            if best is None or gain > best[0]:
                best = (gain, a, bb, d)
    if best is None:
        log("v3x arms-in: no admissible carry change; rest kept"); return
    _, a, bb, d = best
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.mode_set(mode="POSE")
    ua, fa, hd = (tgt.pose.bones["mixamorig:%s%s" % (nm, k)] for k in ("Arm", "ForeArm", "Hand"))
    def turn(pb, deg):
        R = Matrix.Rotation(math.radians(sgn * deg), 4, Vector((0, 1, 0)))
        pb.matrix = Matrix.Translation(pb.head) @ R @ Matrix.Translation(-pb.head) @ pb.matrix
        bpy.context.view_layer.update()
    turn(ua, a); turn(fa, bb); turn(hd, -(a + bb))
    if fix_deg:
        Gp = Vector((G0 + d).tolist()); R4 = Matrix(Rfix.tolist()).to_4x4()
        hd.matrix = Matrix.Translation(Gp) @ R4 @ Matrix.Translation(-Gp) @ hd.matrix
        bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = body.evaluated_get(dg).to_mesh()
    co = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get("co", co)
    body.evaluated_get(dg).to_mesh_clear()
    body.data.vertices.foreach_set("co", co); body.data.update()
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    W = _co(body)
    log("v3x weapon arm carry: in %.0f cm, up %.0f cm (arm %+d, forearm %+d deg); weapon lowest %.2f m; rest width %.2f m" % (
        -sgn * d[0] * 100, d[2] * 100, a, bb, W[rig][:, 2].min(), W[:, 0].max() - W[:, 0].min()))


# ------------------------------------------------------------------------------------------------ authored clips
# key: (u, weapon wrist (r, f, u) in arm lengths from the weapon shoulder | None = carry,
#          weapon axis (r, f, u) | None, weapon side (r, f, u) | None,
#          free wrist: ("sh", (r, f, u)) from the free shoulder, ("head", (r, f, u)) metres from the head | None,
#          torso twist deg (about up; + turns the chest's left side forward), torso lean deg (forward))
# r is the CHARACTER's right (-X), f forward (-Y), u up.
L_STRING = ("string", None)
AUTH = {
    "lisvel_v3": {
        # draw-and-release: the bow arm comes up and holds the bow steady at full reach from 0.16 to 0.75; the draw hand
        # takes the string at 0.16, reaches the anchor (cheek) at 0.36, holds, and releases at 0.40 (arrow leaves)
        "attack1": (20, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.16, (0.0, 0.90, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), L_STRING, 30, 4),
            (0.36, (0.0, 0.92, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), ("head", (0.06, 0.10, -0.06)), 38, 4),
            (STRIKE, (0.0, 0.92, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), ("head", (0.07, 0.08, -0.06)), 38, 4),
            (0.48, (0.0, 0.92, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), ("head", (0.20, -0.06, -0.02)), 36, 3),
            (0.75, (0.0, 0.86, 0.06), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 24, 2),
            (1.00, None, None, None, None, 0, 0)]),
        "attack2": (20, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.16, (0.0, 0.88, 0.18), (0.22, 0.0, 1.0), (0, -1, 0), L_STRING, 32, 2),
            (0.36, (0.0, 0.90, 0.18), (0.22, 0.0, 1.0), (0, -1, 0), ("head", (0.06, 0.10, -0.04)), 40, 2),
            (STRIKE, (0.0, 0.90, 0.18), (0.22, 0.0, 1.0), (0, -1, 0), ("head", (0.07, 0.08, -0.04)), 40, 2),
            (0.48, (0.0, 0.90, 0.18), (0.22, 0.0, 1.0), (0, -1, 0), ("head", (0.20, -0.06, 0.00)), 38, 2),
            (0.75, (0.0, 0.84, 0.10), (0.22, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 24, 1),
            (1.00, None, None, None, None, 0, 0)]),
        # Q (Dawn Line, a piercing shot): a deeper, slower-looking draw, same release key
        "cast_a1": (22, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.18, (0.0, 0.90, 0.12), (0.10, 0.0, 1.0), (0, -1, 0), L_STRING, 34, 6),
            (0.36, (0.0, 0.93, 0.12), (0.10, 0.0, 1.0), (0, -1, 0), ("head", (0.08, 0.06, -0.06)), 44, 6),
            (STRIKE, (0.0, 0.93, 0.12), (0.10, 0.0, 1.0), (0, -1, 0), ("head", (0.09, 0.04, -0.06)), 44, 6),
            (0.50, (0.0, 0.93, 0.12), (0.10, 0.0, 1.0), (0, -1, 0), ("head", (0.24, -0.10, 0.02)), 40, 4),
            (0.75, (0.0, 0.86, 0.06), (0.10, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 24, 2),
            (1.00, None, None, None, None, 0, 0)]),
        # E (Morning Draw, a self buff): the bow raised high overhead at the key, the free hand open beside it
        "cast_a3": (24, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.26, (-0.65, 0.25, 0.45), (-0.20, 0.05, 1.0), (0, -1, 0), ("sh", (0.15, 0.30, 0.10)), 0, -4),
            (STRIKE, (-0.60, 0.15, 0.80), (-0.25, 0.0, 1.0), (0, -1, 0), ("sh", (0.15, 0.30, 0.20)), 0, -6),
            (0.62, (-0.60, 0.15, 0.75), (-0.25, 0.0, 1.0), (0, -1, 0), ("sh", (0.15, 0.30, 0.15)), 0, -5),
            (1.00, None, None, None, None, 0, 0)]),
        # W (Backstep, castTime 0.1: the clip's first 40 % is the 0.1 s cast, the hop itself is the dash state): crouch,
        # push off at the key, rising. The bow is held steady out front at the target the whole time, the draw hand low
        # by the quiver; legs authored in LEGS (no dive roll: the roll dragged the bow through her body)
        "cast_a2": (14, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.25, (0.0, 0.80, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 20, 8),
            (STRIKE, (0.0, 0.82, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 22, 6),
            (0.70, (0.0, 0.82, 0.12), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 22, 4),
            (1.00, None, None, None, None, 0, 0)]),
        # dash (the hop across the dash's progress, actors.ts): push, airborne tuck, landing that absorbs, stand
        "dash": (20, "idle", [
            (0.00, (0.0, 0.80, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 20, 6),
            (0.45, (0.0, 0.82, 0.14), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.40)), 22, 4),
            (0.85, (0.0, 0.80, 0.06), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 20, 12),
            (1.00, None, None, None, None, 0, 0)]),
        # death: the bow is let go out to her left as she falls (the carry pose laid it across her body: 31 verts inside)
        "death": (57, "death", [
            (0.00, None, None, None, None, 0, 0),
            (0.20, (-0.55, 0.35, -0.10), (-0.30, 0.50, 1.0), None, None, 0, 0),
            (0.45, (-0.95, 0.15, 0.00), (0.0, 1.0, 0.15), (1, 0, 0), None, 0, 0),
            (1.00, (-0.95, 0.15, 0.00), (0.0, 1.0, 0.10), (1, 0, 0), None, 0, 0)]),
        # R (Sun Corridor): the shot loosed high into the sky
        "cast_ult": (30, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.20, (-0.25, 0.55, 0.60), (0.20, -0.75, 0.65), (0, -0.65, -0.75), L_STRING, 30, -8),
            (0.36, (-0.25, 0.58, 0.64), (0.20, -0.75, 0.65), (0, -0.65, -0.75), ("head", (0.06, 0.10, 0.06)), 38, -10),
            (STRIKE, (-0.25, 0.58, 0.64), (0.20, -0.75, 0.65), (0, -0.65, -0.75), ("head", (0.07, 0.08, 0.06)), 38, -10),
            (0.50, (-0.25, 0.58, 0.64), (0.20, -0.75, 0.65), (0, -0.65, -0.75), ("head", (0.20, -0.06, 0.10)), 36, -8),
            (0.78, (0.0, 0.80, 0.10), (0.18, 0.0, 1.0), (0, -1, 0), ("sh", (0.10, 0.30, -0.45)), 20, 0),
            (1.00, None, None, None, None, 0, 0)]),
    },
    "dunsom_v3": {
        # (b6) the grip sits ~45 % up a 2.2 m crook: every pose keeps the shaft >= ~45 deg above horizontal (a flatter
        # shaft drives the lower half back through his body) and the hand >= 0.45 arm-lengths out to his right while
        # the crook is high (the hat brim is 0.35 m wide). Measured in b5: head / upper-arm vertices inside the crook.
        # attacks: the hook thrust at the target, the bolt leaves at the key (0.42)
        "attack1": (20, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.22, (0.55, 0.20, 0.25), (0.15, -0.15, 1.0), None, None, -6, -3),
            (SK, (0.45, 0.80, 0.15), (0.05, 0.75, 1.0), None, None, -16, 7),
            (0.60, (0.45, 0.75, 0.12), (0.05, 0.70, 1.0), None, None, -14, 6),
            (1.00, None, None, None, None, 0, 0)]),
        "attack2": (20, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.22, (0.65, 0.10, 0.35), (0.35, -0.10, 1.0), None, None, -10, -3),
            (SK, (0.40, 0.78, 0.20), (-0.20, 0.70, 1.0), None, None, -20, 7),
            (0.60, (0.40, 0.74, 0.17), (-0.20, 0.65, 1.0), None, None, -18, 6),
            (1.00, None, None, None, None, 0, 0)]),
        # Q (Draw In): the hook thrown out, then hauled back upright beside him at the key
        "cast_a1": (24, "cast1", [
            (0.00, None, None, None, None, 0, 0),
            (0.20, (0.50, 0.85, 0.25), (0.05, 0.85, 1.0), None, None, -12, 8),
            (STRIKE, (0.60, 0.25, 0.10), (0.10, -0.10, 1.0), None, None, 6, -6),
            (0.75, (0.60, 0.25, 0.08), (0.10, -0.08, 1.0), None, None, 4, -4),
            (1.00, None, None, None, None, 0, 0)]),
        # W (Crook Sweep): the hook swept from his right across the front at the key, shaft kept steep
        "cast_a2": (18, "cast2", [
            (0.00, None, None, None, None, 0, 0),
            (0.22, (0.80, 0.25, 0.12), (0.85, 0.30, 1.0), None, None, -18, 4),
            (STRIKE, (0.35, 0.95, -0.30), (-0.50, 0.85, 1.0), None, None, 12, 12),
            (0.62, (0.33, 0.90, -0.30), (-0.55, 0.85, 1.0), None, None, 10, 11),
            (1.00, None, None, None, None, 0, 0)]),
        # E (Step Through Dusk, a blink): the crook planted beside him at the key
        "cast_a3": (16, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.24, (0.55, 0.25, 0.30), (0.05, 0.10, 1.0), None, None, 0, -4),
            (STRIKE, (0.55, 0.30, -0.05), (0.05, 0.10, 1.0), None, None, 0, 4),
            (0.68, (0.55, 0.30, -0.05), (0.05, 0.10, 1.0), None, None, 0, 3),
            (1.00, None, None, None, None, 0, 0)]),
        # R (Driving Hour): the crook raised high out to his right, then driven forward at the key
        "cast_ult": (24, "idle", [
            (0.00, None, None, None, None, 0, 0),
            (0.20, (0.60, 0.10, 0.65), (0.10, 0.05, 1.0), None, ("sh", (0.25, 0.35, 0.40)), 0, -8),
            (SK, (0.45, 0.85, 0.25), (0.05, 0.85, 1.0), None, ("sh", (0.30, 0.55, 0.10)), -14, 10),
            (0.75, (0.45, 0.80, 0.22), (0.05, 0.80, 1.0), None, ("sh", (0.30, 0.50, 0.05)), -12, 8),
            (1.00, None, None, None, None, 0, 0)]),
    },
}
# fighters_D (2026-12-17): Vashil's bell rod (0.85 m, gripped 30 % up, the brass striker knob 0.6 m above the fist).
# Every strike lands the knob forward at the target at u = SK (the 95 %-of-travel frame falls on 0.40); raised poses keep
# the hand >= 0.45 arm-lengths out to his right so the rod never crosses the bell ring above his head.
AUTH["vashil_v5a"] = {
    # (b2) the rod is gripped 30 % up, so a rod pointing along the forearm drives its foot into the elbow / upper arm
    # (b1: 1-24 upper_arm.R vertices inside): every strike keeps the rod >= ~35 deg above the forearm line, knob up-forward
    # auto attack: a quick tap of the knob at the target (the bolt leaves at the key)
    "attack1": (20, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.22, (0.50, 0.30, 0.30), (0.10, -0.35, 1.0), None, None, -8, -3),
        (SK, (0.36, 0.84, 0.10), (0.0, 0.85, 1.0), None, None, -14, 6),
        (0.60, (0.36, 0.80, 0.08), (0.0, 0.80, 1.0), None, None, -12, 5),
        (1.00, None, None, None, None, 0, 0)]),
    # second attack: a backhand flick from out right, knob crossing in to the target
    "attack2": (20, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.22, (0.70, 0.20, 0.30), (0.25, 0.40, 1.0), None, None, -10, -3),
        (SK, (0.28, 0.84, 0.12), (-0.25, 0.85, 1.0), None, None, -18, 6),
        (0.60, (0.28, 0.80, 0.10), (-0.25, 0.80, 1.0), None, None, -16, 5),
        (1.00, None, None, None, None, 0, 0)]),
    # Q Peal: the rod raised high, then struck forward-down as if on a bell at the target point
    "cast_a1": (22, "cast1", [
        (0.00, (0.50, 0.30, 0.32), (0.10, -0.30, 1.0), None, None, 0, 0),
        (0.24, (0.55, 0.25, 0.70), (0.15, -0.25, 1.0), None, None, -6, -5),
        (SK, (0.40, 0.86, 0.22), (0.0, 1.0, 0.75), None, None, -14, 10),
        (0.70, (0.40, 0.82, 0.18), (0.0, 1.0, 0.80), None, None, -12, 8),
        (1.00, None, None, None, None, 0, 0)]),
    # W Glass Chime: a fast flick, the rod snapping out at the target
    "cast_a2": (16, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.24, (0.45, 0.40, 0.35), (0.05, 0.15, 1.0), None, None, -6, -2),
        (SK, (0.32, 0.92, 0.28), (0.0, 1.0, 0.85), None, None, -16, 6),
        (0.62, (0.32, 0.88, 0.25), (0.0, 1.0, 0.90), None, None, -14, 5),
        (1.00, None, None, None, None, 0, 0)]),
    # E Ring Out: the rod swung from his right across the front (90 deg cone), ending pointed forward-left at the key
    "cast_a3": (20, "cast2", [
        (0.00, (0.50, 0.30, 0.32), (0.10, -0.30, 1.0), None, None, 0, 0),
        (0.22, (0.85, 0.35, 0.20), (0.30, 0.65, 1.0), None, None, -18, 3),
        (SK, (0.12, 0.86, 0.18), (-0.55, 0.85, 1.0), None, None, 16, 8),
        (0.64, (0.13, 0.84, 0.18), (-0.50, 0.85, 1.0), None, None, 14, 7),   # held (a further drift left read as the strike)
        (0.82, (0.45, 0.60, 0.15), (0.15, 0.60, 1.0), None, None, 4, 3),     # back out front-right (straight to the base pose the rod crossed his head, b4)
        (1.00, (0.50, 0.30, 0.32), (0.10, -0.30, 1.0), None, None, 0, 0)]),  # cast2's last pose put the rod 2 cm off the bell ring (b5)
    # R Morning Toll: both arms up, the rod raised high out to his right, then the great toll forward-down at the key
    "cast_ult": (30, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.22, (0.60, 0.20, 0.72), (0.20, 1.0, 0.60), None, ("sh", (0.25, 0.35, 0.40)), 0, -8),
        (SK, (0.42, 0.86, 0.15), (0.0, 1.0, 0.70), None, ("sh", (0.30, 0.55, 0.10)), -14, 12),
        (0.75, (0.42, 0.82, 0.12), (0.0, 1.0, 0.75), None, ("sh", (0.30, 0.50, 0.05)), -12, 10),
        (1.00, None, None, None, None, 0, 0)]),
    # dash: the Mixamo dodge is a floor roll (the rod and the bell ring went through his head and the floor, b3), out of
    # character for a bell ringer; as Lisvel: a hop on the standing body (LEGS), the rod held up in front the whole way
    "dash": (20, "idle", [
        (0.00, (0.45, 0.45, 0.25), (0.05, 0.35, 1.0), None, ("sh", (0.15, 0.30, -0.40)), 0, 6),
        (0.45, (0.45, 0.48, 0.30), (0.05, 0.35, 1.0), None, ("sh", (0.15, 0.30, -0.35)), 0, 4),
        (0.85, (0.45, 0.45, 0.22), (0.05, 0.35, 1.0), None, ("sh", (0.15, 0.30, -0.40)), 0, 10),
        (1.00, None, None, None, None, 0, 0)]),
}

# 2026-12-18 Tunlan (shadow puppeteer): the lantern-staff in the right fist (0.55 m of staff + lantern above the fist,
# 0.40 m below), the LEFT hand free and doing the shadow work. Lantern poses keep vashil's proven clearances (staff >= ~35
# deg above the forearm line, hand out to her right when raised, so the staff never crosses the wide hat brim); every
# release lands at u = SK with the lantern pushed forward at the target and the left hand thrown out.
AUTH["tunlan_v5a"] = {
    # (b1, 2026-12-18) the wide hat brim (z 1.62-1.66 m, radius 0.31 m round the head) is rigid on the head: rising
    # straight from the carry swept the lantern UNDER the brim (attack1 0.7 cm, W 29 / E 11 head vertices inside, R 0.04
    # cm). Every raise / lower now goes through an OUT-LOW waypoint (hand 0.8 arm-lengths out to her right, staff top
    # tilted out), so the lantern only rises once it is outside the brim.
    # auto attack: the lantern pushed at the target, the bolt leaves at the key
    "attack1": (20, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.20, (0.70, 0.45, 0.05), (0.40, 0.15, 1.0), None, None, -6, -2),
        (SK, (0.36, 0.84, 0.10), (0.0, 0.85, 1.0), None, None, -14, 6),
        (0.62, (0.36, 0.80, 0.08), (0.0, 0.80, 1.0), None, None, -12, 5),
        (0.85, (0.70, 0.45, 0.0), (0.40, 0.15, 1.0), None, None, -4, 2),
        (1.00, None, None, None, None, 0, 0)]),
    # second attack: lantern held up out beside her, the LEFT hand flicks the shadow-bolt out at the key
    "attack2": (20, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.22, (0.70, 0.35, 0.20), (0.30, 0.10, 1.0), None, ("sh", (0.05, 0.25, -0.20)), 8, -2),
        (SK, (0.65, 0.50, 0.15), (0.25, 0.40, 1.0), None, ("sh", (0.15, 0.90, 0.05)), 16, 6),
        (0.62, (0.65, 0.48, 0.13), (0.25, 0.40, 1.0), None, ("sh", (0.15, 0.86, 0.03)), 14, 5),
        (1.00, None, None, None, None, 0, 0)]),
    # Q Hound Shadow: the lantern swung low and forward, the left hand thrown forward-low along the ground at the key
    "cast_a1": (22, "cast1", [
        (0.00, (0.50, 0.30, 0.32), (0.10, -0.30, 1.0), None, None, 0, 0),
        (0.24, (0.60, 0.20, 0.40), (0.20, -0.20, 1.0), None, ("sh", (-0.10, 0.20, -0.15)), 6, -4),
        (SK, (0.40, 0.80, 0.05), (0.0, 0.90, 1.0), None, ("sh", (0.10, 0.85, -0.35)), -10, 14),
        # (b3) the hold eases back (it crept further forward than the key: release read 33 ms late, > 1 frame)
        (0.70, (0.40, 0.72, 0.05), (0.0, 0.80, 1.0), None, ("sh", (0.10, 0.78, -0.32)), -8, 8),
        (1.00, None, None, None, None, 0, 0)]),
    # W Hand Shadow: the lantern raised out to her right, the left hand reaches out high in front and grips at the key
    "cast_a2": (18, "idle", [
        (0.00, None, None, None, None, 0, 0),
        # (b2) out-low waypoint as attack1's (0.80 / axis 0.45 left the brim 1.1 cm off at frame 1)
        (0.14, (0.70, 0.45, 0.05), (0.40, 0.15, 1.0), None, ("sh", (0.0, 0.35, 0.0)), 4, 0),
        (0.28, (0.80, 0.32, 0.42), (0.35, 0.05, 1.0), None, ("sh", (0.0, 0.45, 0.20)), 10, -2),
        (0.37, (0.75, 0.50, 0.40), (0.30, 0.35, 1.0), None, ("sh", (0.10, 0.92, 0.25)), 18, 6),   # (b3) key 0.37: read 34 ms late at SK
        (0.62, (0.75, 0.44, 0.38), (0.30, 0.30, 1.0), None, ("sh", (0.10, 0.86, 0.22)), 16, 3),   # (b3) hold eases back
        (0.84, (0.80, 0.30, 0.05), (0.45, 0.10, 1.0), None, ("sh", (0.0, 0.35, 0.0)), 4, 0),
        (1.00, None, None, None, None, 0, 0)]),
    # E Lamp Flare: the lantern thrust up high out to her right at the key (flare), the left hand up before the mask
    "cast_a3": (22, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.18, (0.80, 0.30, 0.05), (0.45, 0.10, 1.0), None, ("sh", (0.10, 0.35, 0.05)), 0, 2),
        (SK, (0.80, 0.30, 0.70), (0.30, 0.20, 1.0), None, ("sh", (0.20, 0.55, 0.25)), 0, -6),
        (0.66, (0.80, 0.30, 0.67), (0.30, 0.20, 1.0), None, ("sh", (0.20, 0.55, 0.22)), 0, -5),
        (0.85, (0.80, 0.30, 0.05), (0.45, 0.10, 1.0), None, ("sh", (0.10, 0.35, 0.0)), 0, 1),
        (1.00, None, None, None, None, 0, 0)]),
    # R Shadow Play: both arms up and out (lantern high right, left hand spread high left), then both driven forward
    # at the key: the great beast thrown over the cone
    "cast_ult": (32, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.10, (0.80, 0.25, 0.05), (0.45, 0.10, 1.0), None, ("sh", (-0.40, 0.30, 0.10)), 0, -2),
        (0.24, (0.80, 0.25, 0.62), (0.35, 0.40, 1.0), None, ("sh", (-0.45, 0.35, 0.55)), 0, -8),
        (SK, (0.42, 0.86, 0.15), (0.0, 1.0, 0.70), None, ("sh", (0.05, 0.90, 0.20)), -6, 12),
        (0.72, (0.42, 0.82, 0.12), (0.0, 1.0, 0.75), None, ("sh", (0.05, 0.86, 0.15)), -5, 10),
        (0.88, (0.75, 0.45, 0.0), (0.40, 0.10, 1.0), None, ("sh", (0.0, 0.40, -0.20)), -2, 3),
        (1.00, None, None, None, None, 0, 0)]),
    # dash: a hop on the standing body, lantern held up in front the whole way (as vashil)
    "dash": (20, "idle", [
        (0.00, (0.45, 0.45, 0.25), (0.05, 0.35, 1.0), None, ("sh", (0.15, 0.30, -0.40)), 0, 6),
        (0.45, (0.45, 0.48, 0.30), (0.05, 0.35, 1.0), None, ("sh", (0.15, 0.30, -0.35)), 0, 4),
        (0.85, (0.45, 0.45, 0.22), (0.05, 0.35, 1.0), None, ("sh", (0.15, 0.30, -0.40)), 0, 10),
        (1.00, None, None, None, None, 0, 0)]),
}


# 2026-12-18 Rishal (dialcross, two reverse-grip glass knives). Key = (u, right wrist, right blade axis, right edge side,
# ("shk", left wrist from the LEFT shoulder, left blade axis, left edge side) | None, torso twist, lean). The blade axis is
# given as a hint and made perpendicular to the forearm line (a reverse grip runs across the fist, so a natural wrist
# keeps the blade roughly square to the forearm); the edge side defaults to the forearm line (edge toward the knuckles).
# Every cut lands at u = SK with the cutting knife sweeping forward through the target; None = the base clip's own pose.
def _kp(pos, hint):
    p = Vector(pos).normalized(); h = Vector(hint)
    a = h - p * h.dot(p)
    return tuple(a.normalized()) if a.length > 1e-4 else tuple(h.normalized())


def _R(pos, hint, side=None):
    return (pos, _kp(pos, hint), side if side is not None else pos)


def _Lk(pos, hint, side=None):
    return ("shk", pos, _kp(pos, hint), side if side is not None else pos)


_BK, _BKL = (0.2, -1.0, 0.1), (-0.2, -1.0, 0.1)        # blade trailing back (sprint / dash / wind-up)
# edge side of the idle carry (measured on the rest grip: edge out and down) - keys that hold the blade back use it, so
# the blend into / out of the base clip turns the hand a little and not half a turn through the hip (v2 dash: 22 hip
# vertices inside the right knife while the hand swung back to idle)
_EDR, _EDL = (0.6, 0.0, -0.8), (-0.6, 0.0, -0.8)
_GR = _R((0.25, 0.45, 0.10), (0.3, -1.0, 0.2), _EDR)          # right knife held at guard, blade back-out
_GL = _Lk((-0.25, 0.45, 0.10), (-0.3, -1.0, 0.2), _EDL)      # left knife at guard
AUTH["rishal_v5a"] = {
    # auto attack: a right forehand cut, from out right across the front, the left knife held at guard
    "attack1": (20, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.20,) + _R((0.65, 0.30, 0.30), (0.5, -1.0, 0.3)) + (_GL, 10, -2),
        (SK,) + _R((-0.05, 0.85, 0.10), (1.0, 0.2, 0.0)) + (_GL, -16, 6),
        (0.60,) + _R((0.00, 0.80, 0.08), (1.0, 0.2, 0.0)) + (_GL, -14, 5),
        (1.00, None, None, None, None, 0, 0)]),
    # second attack: the mirror cut with the LEFT knife, the right at guard
    "attack2": (20, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.20,) + _GR + (_Lk((-0.65, 0.30, 0.30), (-0.5, -1.0, 0.3)), -10, -2),
        (SK,) + _GR + (_Lk((0.05, 0.85, 0.10), (-1.0, 0.2, 0.0)), 16, 6),
        (0.60,) + _GR + (_Lk((0.00, 0.80, 0.08), (-1.0, 0.2, 0.0)), 14, 5),
        (1.00, None, None, None, None, 0, 0)]),
    # crit: both knives raised high, then scissored down-forward-out together
    "crit": (22, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.22,) + _R((0.40, 0.20, 0.60), (0.3, -1.0, 0.6)) + (_Lk((-0.40, 0.20, 0.60), (-0.3, -1.0, 0.6)), 0, -6),
        (SK,) + _R((0.40, 0.85, -0.05), (1.0, 0.1, -0.3)) + (_Lk((-0.40, 0.85, -0.05), (-1.0, 0.1, -0.3)), 0, 10),
        (0.62,) + _R((0.40, 0.80, -0.06), (1.0, 0.1, -0.3)) + (_Lk((-0.40, 0.80, -0.06), (-1.0, 0.1, -0.3)), 0, 9),
        (1.00, None, None, None, None, 0, 0)]),
    # Q Glass Dash (castTime 0, then the dash clip): a sprinter's launch, leaning in, both knives swept back
    "cast_a1": (18, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.25,) + _R((0.40, -0.20, -0.25), _BK, _EDR) + (_Lk((-0.40, -0.20, -0.25), _BKL, _EDL), 0, 16),
        (SK,) + _R((0.42, -0.25, -0.22), _BK, _EDR) + (_Lk((-0.42, -0.25, -0.22), _BKL, _EDL), 0, 18),
        (0.75,) + _R((0.42, -0.22, -0.24), _BK, _EDR) + (_Lk((-0.42, -0.22, -0.24), _BKL, _EDL), 0, 14),
        (1.00, None, None, None, None, 0, 0)]),
    # W Glint Cut (two slashes): right cut at 0.22, left cut at the key
    "cast_a2": (20, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.10,) + _R((0.60, 0.30, 0.30), (0.5, -1.0, 0.3)) + (_GL, 8, -2),
        (0.22,) + _R((-0.05, 0.85, 0.10), (1.0, 0.2, 0.0)) + (_Lk((-0.60, 0.30, 0.30), (-0.5, -1.0, 0.3)), -14, 5),
        (SK,) + _GR + (_Lk((0.05, 0.85, 0.10), (-1.0, 0.2, 0.0)), 16, 6),
        (0.62,) + _GR + (_Lk((0.00, 0.80, 0.08), (-1.0, 0.2, 0.0)), 14, 5),
        (1.00, None, None, None, None, 0, 0)]),
    # E Feint (castTime 0): springs back, both knives up before the chest, blades up-out
    "cast_a3": (18, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.25,) + _R((0.15, 0.55, 0.30), (0.6, 0.0, 1.0)) + (_Lk((-0.15, 0.55, 0.30), (-0.6, 0.0, 1.0)), 0, -4),
        (SK,) + _R((0.15, 0.55, 0.32), (0.6, 0.0, 1.0)) + (_Lk((-0.15, 0.55, 0.32), (-0.6, 0.0, 1.0)), 0, -8),
        (0.70,) + _R((0.15, 0.52, 0.28), (0.6, 0.0, 1.0)) + (_Lk((-0.15, 0.52, 0.28), (-0.6, 0.0, 1.0)), 0, -4),
        (1.00, None, None, None, None, 0, 0)]),
    # R Long Glint (castTime 0.2, then the rush): crouched, knives drawn back low; at the key the lunge, right knife
    # thrown forward, left swept back
    "cast_ult": (30, "idle", [
        (0.00, None, None, None, None, 0, 0),
        (0.25,) + _R((0.45, -0.10, -0.20), _BK, _EDR) + (_Lk((-0.45, -0.10, -0.20), _BKL, _EDL), 0, 14),
        (SK,) + _R((0.20, 0.90, 0.05), (1.0, 0.2, 0.0)) + (_Lk((-0.40, -0.25, -0.20), _BKL, _EDL), -14, 16),
        (0.75,) + _R((0.20, 0.86, 0.04), (1.0, 0.2, 0.0)) + (_Lk((-0.40, -0.22, -0.20), _BKL, _EDL), -12, 14),
        (1.00, None, None, None, None, 0, 0)]),
    # dash: a hop on the standing body leaning into the sprint, both knives trailing back
    "dash": (20, "idle", [
        (0.00,) + _R((0.38, -0.22, -0.28), _BK, _EDR) + (_Lk((-0.38, -0.22, -0.28), _BKL, _EDL), 0, 16),
        (0.45,) + _R((0.40, -0.25, -0.25), _BK, _EDR) + (_Lk((-0.40, -0.25, -0.25), _BKL, _EDL), 0, 14),
        (0.85,) + _R((0.38, -0.22, -0.28), _BK, _EDR) + (_Lk((-0.38, -0.22, -0.28), _BKL, _EDL), 0, 18),
        (1.00,) + _R((0.38, -0.22, -0.28), _BK, _EDR) + (_Lk((-0.38, -0.22, -0.28), _BKL, _EDL), 0, 16)]),   # loops
}

# v5a bow re-pose (2026-12-17, read at the game camera): the v3 keys hold the bow upright (axis ~10 deg off vertical),
# which the high top-down camera foreshortens to a stub. v5a keeps every key's timing, wrist target and draw hand,
# and only turns the bow: canted ~70 deg toward the draw side in the draws (nearly flat), laid flat overhead in E,
# canted in the sky shot, and an authored idle that carries it low and diagonal across the front (the old Lisvel's look).
V5_BOW = {   # role -> (axis (r, f, u), side (r, f, u) | None = keep)
    # round 2 (in-game check): 60 deg read as a short diagonal from behind; ~17 deg off horizontal reads like the old
    # Lisvel's flat bow across her front
    "attack1": ((0.95, 0.0, 0.30), None), "attack2": ((0.95, 0.0, 0.32), None),
    "cast_a1": ((0.93, 0.0, 0.36), None), "cast_a2": ((0.95, 0.0, 0.30), None), "dash": ((0.95, 0.0, 0.30), None),
    "cast_a3": ((0.35, 1.0, 0.25), (1, 0, 0)), "cast_ult": ((0.70, -0.45, 0.45), None),
}
V5_IDLE = (None, "idle", [   # None: the base idle's own length (the loop stays as long as it was)
    # round 2: held out at her left side, top limb forward-out-up (across the front it hid behind her from the back)
    (0.00, (-0.40, 0.30, -0.55), (-0.45, 0.65, 0.60), (1, 0, 0), None, 0, 0),
    (0.50, (-0.40, 0.32, -0.53), (-0.45, 0.65, 0.62), (1, 0, 0), None, 0, 0),
    (1.00, (-0.40, 0.30, -0.55), (-0.45, 0.65, 0.60), (1, 0, 0), None, 0, 0)])


def _lisvel_v5_auth(base):
    out = {}
    for role, (N, b, ks) in base.items():
        if role in V5_BOW:
            ax, sd = V5_BOW[role]
            ks = [k if k[1] is None else (k[0], k[1], ax, sd if sd is not None else k[3]) + tuple(k[4:]) for k in ks]
        out[role] = (N, b, ks)
    out["idle"] = V5_IDLE
    return out


BASE_CLIPS = {"lisvel_v3": {"attack1": "anim_idle.glb", "attack2": "anim_idle.glb", "cast_a1": "anim_idle.glb",
                            "cast_a2": "anim_idle.glb", "cast_a3": "anim_idle.glb", "cast_ult": "anim_idle.glb", "dash": "anim_idle.glb"},
              "dunsom_v3": {"attack1": "anim_idle.glb", "attack2": "anim_idle.glb", "cast_a1": "anim_cast1.glb",
                            "cast_a2": "anim_cast2.glb", "cast_a3": "anim_idle.glb", "cast_ult": "anim_idle.glb"},
              "vashil_v5a": {"attack1": "anim_idle.glb", "attack2": "anim_idle.glb", "cast_a1": "anim_cast1.glb",
                             "cast_a2": "anim_idle.glb", "cast_a3": "anim_cast2.glb", "cast_ult": "anim_idle.glb", "dash": "anim_idle.glb"},
              "tunlan_v5a": {"attack1": "anim_idle.glb", "attack2": "anim_idle.glb", "cast_a1": "anim_cast1.glb",
                             "cast_a2": "anim_idle.glb", "cast_a3": "anim_idle.glb", "cast_ult": "anim_idle.glb", "dash": "anim_idle.glb"},
              "rishal_v5a": {"attack1": "anim_idle.glb", "attack2": "anim_idle.glb", "crit": "anim_idle.glb", "cast_a1": "anim_idle.glb",
                             "cast_a2": "anim_idle.glb", "cast_a3": "anim_idle.glb", "cast_ult": "anim_idle.glb", "dash": "anim_idle.glb"}}


# authored legs on top of a standing base clip (2026-12-16, Lisvel's backstep + dash): per key
# (u, hips down/up m, hips back m (+ = backward), both ankles up m, ankles back m, toe pitch deg (+ = toes down));
# the ankles are IK'd (two-bone) to their first-frame standing spots + the offsets, the hips moved by the offsets
LEGS = {
    "lisvel_v3": {
        "cast_a2": [(0.00, 0.0, 0.0, 0.0, 0.0, 0), (0.25, -0.12, 0.0, 0.0, 0.0, 0), (STRIKE, -0.04, 0.0, 0.0, 0.0, 0),
                    (0.60, 0.10, 0.02, 0.10, 0.0, 20), (0.85, 0.04, 0.0, 0.04, 0.0, 8), (1.00, 0.0, 0.0, 0.0, 0.0, 0)],
        "dash": [(0.00, -0.04, 0.0, 0.0, 0.0, 0), (0.15, 0.12, 0.02, 0.14, -0.02, 25), (0.45, 0.22, 0.03, 0.26, -0.04, 15),
                 (0.72, 0.08, 0.02, 0.05, 0.02, 5), (0.85, -0.13, 0.0, 0.0, 0.0, 0), (1.00, 0.0, 0.0, 0.0, 0.0, 0)],
    },
}
LEGS["vashil_v5a"] = {"dash": LEGS["lisvel_v3"]["dash"]}   # fighters_D: the same hop
LEGS["tunlan_v5a"] = {"dash": LEGS["lisvel_v3"]["dash"]}
# Rishal: the dash hop; Feint = Lisvel's backstep crouch-and-push; Long Glint = a crouch before the lunge
LEGS["rishal_v5a"] = {"dash": LEGS["lisvel_v3"]["dash"], "cast_a3": LEGS["lisvel_v3"]["cast_a2"],
                      "cast_ult": [(0.00, 0.0, 0.0, 0.0, 0.0, 0), (0.25, -0.10, 0.0, 0.0, 0.0, 0), (STRIKE, -0.05, 0.0, 0.0, 0.0, 0),
                                   (0.75, -0.04, 0.0, 0.0, 0.0, 0), (1.00, 0.0, 0.0, 0.0, 0.0, 0)]}
# clips whose legs leave the ground: grounded with ONE offset for the whole clip (bl_build GROUND_WHOLE), not per frame
GROUND_WHOLE = {"cast_a2", "dash"}


def _legs_setup(tgt, act, N):
    f0 = int(act.frame_range[0])
    hp = tgt.pose.bones["mixamorig:Hips"]
    legn = [n for sd in ("Left", "Right") for n in ("mixamorig:%sUpLeg" % sd, "mixamorig:%sLeg" % sd, "mixamorig:%sFoot" % sd)]
    base = []
    for i in range(N + 1):
        bpy.context.scene.frame_set(f0 + i)
        base.append((hp.matrix.copy(), {n: tgt.pose.bones[n].rotation_quaternion.copy() for n in legn}))
    bpy.context.scene.frame_set(f0)
    A0 = {sd: tgt.pose.bones["mixamorig:%sFoot" % sd].head.copy() for sd in ("Left", "Right")}
    R0 = {sd: tgt.pose.bones["mixamorig:%sFoot" % sd].matrix.to_3x3().copy() for sd in ("Left", "Right")}
    return base, A0, R0, legn


def _legs_pose(tgt, lk, u, i, base, A0, R0, legn):
    j = max(k for k in range(len(lk) - 1) if lk[k][0] <= u + 1e-9)
    ka, kb = lk[j], lk[j + 1]
    t = _smooth((u - ka[0]) / (kb[0] - ka[0]))
    v = [ka[c] + (kb[c] - ka[c]) * t for c in range(1, 6)]
    hdz, hbk, fdz, fbk, pitch = v
    hp = tgt.pose.bones["mixamorig:Hips"]
    inv3 = tgt.matrix_world.inverted().to_3x3()       # world offsets -> armature space
    Fa = (inv3 @ F).normalized(); Xa = (inv3 @ Vector((1, 0, 0))).normalized()
    M = base[i][0].copy(); M.translation = M.translation + inv3 @ Vector((0, hbk, hdz)); hp.matrix = M
    for n in legn:
        tgt.pose.bones[n].rotation_quaternion = base[i][1][n]
    bpy.context.view_layer.update()
    for sd in ("Left", "Right"):
        pt, ps, pf = (tgt.pose.bones["mixamorig:%s%s" % (sd, b)] for b in ("UpLeg", "Leg", "Foot"))
        H = pt.head.copy(); K = ps.head.copy(); A = pf.head.copy()
        goal = A0[sd] + inv3 @ Vector((0, fbk, fdz))
        L1 = (K - H).length; L2 = (A - K).length
        dv = goal - H; d = min(dv.length, (L1 + L2) * 0.999); dirv = dv.normalized()
        a = (L1 * L1 - L2 * L2 + d * d) / (2 * d); h = math.sqrt(max(0.0, L1 * L1 - a * a))
        bend = (K - H) - dirv * (K - H).dot(dirv)
        bend = bend.normalized() if bend.length > 1e-6 else Fa.copy()
        if bend.dot(Fa) < 0.2:     # knees always bend forward
            bend = (bend + Fa * 2.0).normalized()
        K2 = H + dirv * a + bend * h
        _rot_about(pt, H, (K - H).normalized().rotation_difference((K2 - H).normalized()).to_matrix())
        K = ps.head.copy(); A = pf.head.copy()
        _rot_about(ps, K, (A - K).normalized().rotation_difference((H + dirv * d - K).normalized()).to_matrix())
        Mf = (Matrix.Rotation(math.radians(pitch), 3, Xa) @ R0[sd]).to_4x4(); Mf.translation = pf.head.copy()
        pf.matrix = Mf
        bpy.context.view_layer.update()
    return [hp.name] + legn


def authored():
    return set(AUTH[SRC])


def _vec(t):
    return (RT * t[0] + F * t[1] + UP * t[2])


def _wframe(a, n):
    a = a.normalized(); n = (n - a * n.dot(a)).normalized()
    return Matrix((a, n, a.cross(n))).transposed()


def _ik(ua, fa, hd, S, P, pole, L1, L2):
    """two-bone IK in armature space: upper arm and forearm swung (minimal rotation) so the wrist lands on P with the
    elbow bent toward pole; the hand bone is left to the caller"""
    d = P - S
    dl = max(1e-4, min(d.length, L1 + L2 - 1e-4))
    u = d.normalized()
    pv = pole - u * pole.dot(u)
    pv = pv.normalized() if pv.length > 1e-6 else (UP - u * UP.dot(u)).normalized()
    ca = max(-1.0, min(1.0, (L1 * L1 + dl * dl - L2 * L2) / (2 * L1 * dl)))
    E = S + u * (L1 * ca) + pv * (L1 * math.sqrt(1 - ca * ca))
    _rot_about(ua, S, (fa.head - S).normalized().rotation_difference((E - S).normalized()).to_matrix())
    Pt = S + u * dl
    _rot_about(fa, fa.head.copy(), (hd.head - fa.head).normalized().rotation_difference((Pt - fa.head).normalized()).to_matrix())
    return (hd.head - P).length


def thrusts(tgt, actions, seg, log):
    B = tgt.data.bones
    wn = W_CHAIN(); fn = FREE_CHAIN()
    Lw = ((B[wn[2]].head_local - B[wn[1]].head_local).length, (B[wn[3]].head_local - B[wn[2]].head_local).length)
    Lf = ((B[fn[2]].head_local - B[fn[1]].head_local).length, (B[fn[3]].head_local - B[fn[2]].head_local).length)
    hand_rest = B[wn[3]].matrix_local.to_3x3()
    W0 = _wframe(seg["a0"], seg["n0"])
    grip_local = B[wn[3]].matrix_local.inverted() @ seg["grip"]          # grip centre in the hand's rest frame
    P0 = seg["P0"]
    # string point (bow) in the hand's rest frame: the weapon point nearest the body at grip height
    sgn = 1 if C["side"] == "L" else -1
    if C["kind"] == "bow":
        st = seg["string_pt"]                                              # on the tip-to-tip line at grip height
        string_local = B[wn[3]].matrix_local.inverted() @ Vector(st)
    out_w = _out()
    Larm = Lw[0] + Lw[1]
    if C.get("dual"):
        hand_rest_L = B[fn[3]].matrix_local.to_3x3()
        WL = _wframe(seg["L"]["a0"], seg["L"]["n0"])
    for role, (N, base, ks) in AUTH[SRC].items():
        if role not in actions:
            continue
        act = actions[role]
        f0_ = int(act.frame_range[0])
        if N is None:
            N = int(round(act.frame_range[1])) - f0_
        _trim(act, f0_ + N)
        use_spine = any(k[5] or k[6] for k in ks)      # death keeps its own spine curl (no twist / lean keyed)
        names = set(wn[1:]) | ({"mixamorig:Spine"} if use_spine else set())
        dual = bool(C.get("dual"))
        base_w = base_f = None
        if C.get("carry_from_base"):
            # 2026-12-18 Rishal: a "None" key = the BASE clip's own arm pose at that frame (wrist position + hand turn,
            # armature space), sampled before the arm channels are removed, so the authored clip starts and ends on the
            # base clip (idle) and not on the rest A-pose
            _use(tgt, act); base_w = []; base_f = []
            for i in range(N + 1):
                bpy.context.scene.frame_set(f0_ + i)
                hw = tgt.pose.bones[wn[3]]; hf = tgt.pose.bones[fn[3]]
                base_w.append((hw.head.copy(), hw.matrix.to_3x3().to_quaternion()))
                base_f.append((hf.head.copy(), hf.matrix.to_3x3().to_quaternion()))
        _remove_bones(act, names)
        lk = LEGS.get(SRC, {}).get(role)
        if lk:
            _use(tgt, act)
            lbase, A0, R0, legn = _legs_setup(tgt, act, N)
        free_on = any(k[4] is not None for k in ks)
        fnames = set(fn[1:3]) if free_on else set()
        if dual and free_on:
            fnames = set(fn[1:])                 # the second knife's hand turn is authored too
            _remove_bones(act, fnames)
        _use(tgt, act)
        worst = 0.0
        prevQ = None
        prevQF = [None]
        for i in range(N + 1):
            f = f0_ + i; u = i / N
            bpy.context.scene.frame_set(f)
            pbs = {n: tgt.pose.bones[n] for n in names}
            for pb in pbs.values():
                pb.rotation_quaternion = (1, 0, 0, 0)
            bpy.context.view_layer.update()
            leg_keys = _legs_pose(tgt, lk, u, i, lbase, A0, R0, legn) if lk else []
            j = max(k for k in range(len(ks) - 1) if ks[k][0] <= u + 1e-9)
            ka, kb = ks[j], ks[j + 1]
            t = _smooth((u - ka[0]) / (kb[0] - ka[0]))
            sp = tgt.pose.bones["mixamorig:Spine"]
            tw = ka[5] + (kb[5] - ka[5]) * t; ln = ka[6] + (kb[6] - ka[6]) * t
            # + twist turns the chest's LEFT side forward: about +Z by -deg (Blender: +X left, -Y forward)
            if use_spine:
                _rot_about(sp, sp.head.copy(), Matrix.Rotation(math.radians(-tw), 3, UP) @ Matrix.Rotation(math.radians(ln), 3, Vector((1, 0, 0))))
            ua, fa, hd = (tgt.pose.bones[n] for n in wn[1:])
            S = ua.head.copy()
            Hc = hd.head.copy(); Qc = hd.matrix.to_3x3().to_quaternion()
            Ec = fa.head.copy()
            def wtarget(k):
                if k[1] is None:
                    if base_w is not None:
                        return base_w[i][0], base_w[i][1], None
                    return Hc, Qc, None
                Rw = _wframe(_vec(k[2]), _vec(k[3]) if k[3] is not None else (W0 @ Vector((0, 1, 0))))
                Q = (Rw @ W0.transposed() @ hand_rest).to_quaternion()
                # the GRIP (not the wrist) goes to the target: wrist = target - R @ (grip offset)
                gp = S + _vec(k[1]) * Larm
                R3 = Q.to_matrix()
                wrist = gp - R3 @ hand_rest.inverted() @ (seg["grip"] - B[wn[3]].head_local)
                return wrist, Q, gp
            Pa, Qa, _ = wtarget(ka); Pb, Qb, _ = wtarget(kb)
            P = Pa.lerp(Pb, t)
            if Qa.dot(Qb) < 0:
                Qb = -Qb
            Q = Qa.slerp(Qb, t)
            if prevQ is not None and Q.dot(prevQ) < 0:
                Q = -Q
            prevQ = Q
            pole = (out_w * 0.6 - UP * 1.0 + (Ec - (S + Hc) * 0.5) * 2.0)
            err = _ik(ua, fa, hd, S, P, pole, *Lw)
            M = Q.to_matrix().to_4x4(); M.translation = hd.head.copy()
            hd.matrix = M
            bpy.context.view_layer.update()
            worst = max(worst, err)
            # free arm
            if free_on:
                fua, ffa, fhd = (tgt.pose.bones[n] for n in fn[1:])
                Sf = fua.head.copy(); Hf = fhd.head.copy()
                hd_b = tgt.pose.bones["mixamorig:Head"]
                def ftarget(k):
                    if k[4] is None:
                        return Hf
                    kind, v = k[4]
                    if kind == "string":
                        return hd.matrix @ string_local + (-out_w) * 0.02
                    if kind == "head":
                        return hd_b.head + _vec(v)
                    return Sf + _vec(v) * (Lf[0] + Lf[1])
                if dual:
                    # second knife: grip target + knife orientation (axis, edge) like the weapon hand; None = base pose
                    def fk(k):
                        if k[4] is None:
                            return base_f[i] if base_f is not None else (Hf, fhd.matrix.to_3x3().to_quaternion())
                        kind, v, ax_, sd_ = k[4]
                        RwL = _wframe(_vec(ax_), _vec(sd_) if sd_ is not None else WL @ Vector((0, 1, 0)))
                        QL = (RwL @ WL.transposed() @ hand_rest_L).to_quaternion()
                        gp = Sf + _vec(v) * (Lf[0] + Lf[1])
                        return gp - QL.to_matrix() @ hand_rest_L.inverted() @ (seg["L"]["grip"] - B[fn[3]].head_local), QL
                    (Pfa, Qfa), (Pfb, Qfb) = fk(ka), fk(kb)
                    if Qfa.dot(Qfb) < 0:
                        Qfb = -Qfb
                    QF = Qfa.slerp(Qfb, t)
                    if prevQF[0] is not None and QF.dot(prevQF[0]) < 0:
                        QF = -QF
                    prevQF[0] = QF
                    Pf = Pfa.lerp(Pfb, t)
                    Ef = ffa.head.copy()
                    fpole = (-out_w) * 0.6 - UP * 1.0 + (Ef - (Sf + Hf) * 0.5) * 2.0
                    _ik(fua, ffa, fhd, Sf, Pf, fpole, *Lf)
                    Mf = QF.to_matrix().to_4x4(); Mf.translation = fhd.head.copy(); fhd.matrix = Mf
                    bpy.context.view_layer.update()
                else:
                    Pf = ftarget(ka).lerp(ftarget(kb), t)
                    # the drawing elbow rides high and back
                    fpole = (-out_w) * 0.5 - F * 1.0 + UP * 0.35
                    _ik(fua, ffa, fhd, Sf, Pf, fpole, *Lf)
            for n in list(names) + list(fnames):
                pb = tgt.pose.bones[n]
                pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
            for n in leg_keys:
                pb = tgt.pose.bones[n]
                pb.keyframe_insert("location" if n == "mixamorig:Hips" else "rotation_quaternion", frame=f, group=pb.name)
        log("v3x authored clip", role, "frames", N + 1, "base", base, "worst wrist reach error %.1f cm" % (worst * 100))
    tgt.animation_data.action = None


def lock_arms(tgt, actions, log, carry=None):
    if C.get("lock") is False:
        log("v3x arms NOT locked (dual knives: the base clips keep their own arm swing; the guards clear the blades)")
        return
    for role, act in actions.items():
        if role in AUTH[SRC]:
            continue
        names = set(W_CHAIN())
        _remove_bones(act, names)
        f0, f1 = act.frame_range
        _use(tgt, act)
        for n in names:
            pb = tgt.pose.bones[n]
            pb.rotation_quaternion = (1, 0, 0, 0)
            for f in (f0, f1):
                pb.keyframe_insert("rotation_quaternion", frame=int(f), group=n)
    tgt.animation_data.action = None
    log("v3x weapon arm locked at its carry pose except in", sorted(AUTH[SRC]))


def carry_quat(tgt, deg):
    return None


def shield_room(*a, **k):
    return 1.0


def upright_shield(tgt, actions, log, roles=("run", "walk"), k=0.85, max_deg=60):
    """keep the weapon's long axis near its carry tilt in run / walk (the torso lean tips a held weapon)"""
    wn = W_CHAIN()
    hb = tgt.data.bones[wn[3]]
    res = {}
    if C.get("upright") is False:
        return res
    seg_a0 = getattr(upright_shield, "a0", None)
    if seg_a0 is None:
        return res
    ax_local = hb.matrix_local.to_3x3().inverted() @ seg_a0
    for role in roles:
        act = actions.get(role)
        if act is None:
            continue
        _use(tgt, act)
        f0, f1 = (int(round(x)) for x in act.frame_range)
        ua = tgt.pose.bones[wn[1]]
        qs = []; t0 = []; t1 = []
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            cur = (tgt.pose.bones[wn[3]].matrix.to_3x3() @ ax_local).normalized()
            t0.append(math.degrees(cur.angle(seg_a0)))
            Cq = Quaternion().slerp(cur.rotation_difference(seg_a0), k)
            if math.degrees(Cq.angle) > max_deg:
                Cq = Quaternion(Cq.axis, math.radians(max_deg))
            M = ua.matrix.copy(); h = M.translation.copy()
            Mn = Matrix.Translation(h) @ Cq.to_matrix().to_4x4() @ Matrix.Translation(-h) @ M
            pm = ua.parent.matrix
            rest_rel = ua.parent.bone.matrix_local.inverted() @ ua.bone.matrix_local
            q = (rest_rel.inverted() @ pm.inverted() @ Mn).to_quaternion()
            if qs and q.dot(qs[-1][1]) < 0:
                q.negate()
            qs.append((f, q))
        for f, q in qs:
            ua.rotation_quaternion = q
            ua.keyframe_insert("rotation_quaternion", frame=f, group=ua.name)
        for f in range(f0, f1 + 1):
            bpy.context.scene.frame_set(f)
            cur = (tgt.pose.bones[wn[3]].matrix.to_3x3() @ ax_local).normalized()
            t1.append(math.degrees(cur.angle(seg_a0)))
        res[role] = {"tilt_before_max_deg": round(max(t0), 1), "tilt_after_max_deg": round(max(t1), 1)}
        log("v3x upright weapon", role, res[role])
    tgt.animation_data.action = None
    bpy.context.scene.frame_set(0)
    return res


# ------------------------------------------------------------------------------------------------ guards + checks
def _bvh(body, P, mask):
    polys = [list(p.vertices) for p in body.data.polygons if all(mask[v] for v in p.vertices)]
    # v4a: the Meshy prop has 1916 open edges (prop_attach_report.json), so its inside test uses the same slice hulls
    if not (GEO or PROPMAT):
        return BVHTree.FromPolygons([Vector(v) for v in P], polys, all_triangles=False), len(polys)
    # v4b: the staff is cut out of ONE welded shell, so its surface is open where it was cut (the fist band, the
    # finger contacts) and an odd-hit "inside" test counts the hat / head under an open end as inside the staff.
    # (b2: closing the loops left 883 of 1284 open edges - the cut is ragged.) The solid is therefore a stack of
    # convex hulls, one per 6 cm slice along the shaft (overlapping 1 cm): inside = inside any hull (half-spaces).
    # The surface BVH still gives the clearance distance.
    surf = BVHTree.FromPolygons([Vector(v) for v in P], polys, all_triangles=False)
    W = P[mask]; c0 = W.mean(axis=0); _, _, vt = np.linalg.svd(W - c0); ax = vt[0]
    t = (W - c0) @ ax
    hulls = []
    for a in np.arange(t.min(), t.max(), 0.06):
        pts = W[(t >= a - 0.01) & (t < a + 0.07)]
        if len(pts) < 4:
            continue
        bm = bmesh.new()
        for v in pts:
            bm.verts.new(Vector(v))
        try:
            bmesh.ops.convex_hull(bm, input=bm.verts[:])
        except Exception:
            bm.free(); continue
        cen = np.array(pts.mean(axis=0)); N = []; D = []
        for f in bm.faces:
            if f.calc_area() < 1e-10:
                continue
            n = np.array(f.normal); q = np.array(f.verts[0].co)
            if (cen - q) @ n > 0:
                n = -n
            N.append(n); D.append(n @ q)
        bm.free()
        if len(N) >= 4:
            hulls.append((np.array(N), np.array(D), pts.min(axis=0) - 1e-3, pts.max(axis=0) + 1e-3))
    print("[build] v3x v4b weapon solid: %d slice hulls over %.2f m" % (len(hulls), t.max() - t.min()), flush=True)
    return _HullSolid(surf, hulls), len(polys)


class _HullSolid:
    def __init__(self, surf, hulls):
        self.surf, self.hulls = surf, hulls

    def find_nearest(self, *a):
        return self.surf.find_nearest(*a)

    def ray_cast(self, *a):
        return self.surf.ray_cast(*a)

    def inside(self, pts):
        pts = np.asarray(pts, float).reshape(-1, 3)
        hit = np.zeros(len(pts), bool)
        for N, D, lo, hi in self.hulls:
            box = np.all((pts > lo) & (pts < hi), axis=1) & ~hit
            if box.any():
                q = pts[box]
                hit[np.nonzero(box)[0][np.all(q @ N.T - D <= 0, axis=1)]] = True
        return int(hit.sum())


_inside_v3 = _inside


def _inside(bvh, pts):
    return bvh.inside(pts) if isinstance(bvh, _HullSolid) else _inside_v3(bvh, pts)


def _names_now(tgt):
    """bone names before / after the VALE rename"""
    wn = W_CHAIN()
    if wn[1] in tgt.pose.bones:
        return wn[1], wn[3]
    t = C["side"]
    return "upper_arm." + t, "hand." + t


def floor_guard(tgt, body, actions, seg, log, min_w=0.03, min_h=0.04):
    arm, hand = _names_now(tgt)
    P0 = _co(body); mask = seg["rigid"]
    out = {}
    for role, act in actions.items():
        _use(tgt, act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        frames = list(range(f0, f1 + 1))
        data = []
        for f in frames:
            bpy.context.scene.frame_set(f)
            M = np.array(tgt.pose.bones[hand].matrix @ tgt.data.bones[hand].matrix_local.inverted())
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
                    ax = Vector(rt if axk else fw); a_ok = 150
                    for ang in range(0, 151, 2):
                        R = np.array(Matrix.Rotation(math.radians(sgn * ang), 3, ax))
                        if ((W - S) @ R.T + S)[:, 2].min() >= min_w and ((Hd - S) @ R.T + S)[:, 2].min() >= min_h:
                            a_ok = ang; break
                    angs.append(a_ok)
                sc = (max(angs), sum(angs))
                if best is None or sc < best[0]:
                    best = (sc, axk, sgn, angs)
        _, axk, sgn, angs = best
        a = np.array(angs, float)
        a = np.array([a[max(0, i - 3):i + 4].max() for i in range(len(a))])
        kk = np.exp(-0.5 * (np.arange(-4, 5) / 2.0) ** 2); kk /= kk.sum()
        a = np.maximum(np.convolve(np.pad(a, 4, mode="edge"), kk, mode="valid"), np.array(angs, float))
        pb = tgt.pose.bones[arm]
        base = []
        for f in frames:
            bpy.context.scene.frame_set(f); base.append(pb.rotation_quaternion.copy())
        for f, q, ang in zip(frames, base, a):
            bpy.context.scene.frame_set(f)
            pb.rotation_quaternion = q; bpy.context.view_layer.update()
            rt, fw = _axes(tgt)
            _rot_about(pb, pb.head.copy(), Matrix.Rotation(math.radians(sgn * ang), 3, rt if axk else fw))
            pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
        out[role] = {"weapon_lowest_before_cm": round(min(d[0][:, 2].min() for d in data) * 100, 1),
                     "max_swing_deg": round(float(a.max()), 1), "axis": "chest_right" if axk else "chest_forward"}
    tgt.animation_data.action = None
    log("v3x floor guard:", out)
    return out


def _bodyclear(bvh, lo, hi, O, inv):
    loc = O @ inv[:3, :3].T + inv[:3, 3]
    cand = loc[np.all((loc > lo) & (loc < hi), axis=1)]
    if not len(cand):
        return 9.0, 0
    n_in = _inside(bvh, cand)
    return (-1.0 if n_in else _clear(bvh, cand)), n_in


def body_guard(tgt, body, actions, seg, log, min_d=0.035, sub=3):
    """swing the weapon arm about its shoulder (chest forward or right axis) by the least angle that keeps every body
    vertex >= min_d from the weapon (BVH in the hand frame + inside parity), dilated + smoothed, keyed"""
    arm, hand = _names_now(tgt)
    P0 = _co(body); mask = seg["spear"]
    bvh, _ = _bvh(body, P0, mask)
    lo = P0[mask].min(axis=0) - 0.08; hi = P0[mask].max(axis=0) + 0.08
    others = ~(seg["rigid"] | seg["warm"])
    hr = tgt.data.bones[hand].matrix_local
    dg = bpy.context.evaluated_depsgraph_get()
    out = {}
    for role, act in actions.items():
        _use(tgt, act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        frames = list(range(f0, f1 + 1))
        data = []; worst = 9.0
        for f in frames:
            bpy.context.scene.frame_set(f)
            ob = body.evaluated_get(dg); me = ob.to_mesh()
            co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear()
            O = co.reshape(-1, 3)[others]
            Mh = np.array(tgt.pose.bones[hand].matrix @ hr.inverted())
            S = np.array(tgt.pose.bones[arm].head)
            rt, fw = _axes(tgt)
            dmin, _ = _bodyclear(bvh, lo, hi, O, np.linalg.inv(Mh))
            worst = min(worst, dmin)
            data.append((O, Mh, S, rt, fw, dmin))
        if worst >= min_d:
            continue
        best = None
        for axk in (0, 1):
            for sgn in (1, -1):
                angs = []
                for O, Mh, S, rt, fw, dmin in data:
                    if dmin >= min_d:
                        angs.append(0); continue
                    ax = Vector(rt if axk else fw); a_ok = 45
                    for ang in range(1, 46, 1):
                        R = np.array(Matrix.Rotation(math.radians(sgn * ang), 4, ax))
                        T = np.eye(4); T[:3, 3] = S; Ti = np.eye(4); Ti[:3, 3] = -S
                        Mr = T @ R @ Ti @ Mh
                        if _bodyclear(bvh, lo, hi, O, np.linalg.inv(Mr))[0] >= min_d:
                            a_ok = ang; break
                    angs.append(a_ok)
                sc = (max(angs), sum(angs))
                if best is None or sc < best[0]:
                    best = (sc, axk, sgn, angs)
        _, axk, sgn, angs = best
        a = np.array(angs, float)
        a = np.array([a[max(0, i - 3):i + 4].max() for i in range(len(a))])
        kk = np.exp(-0.5 * (np.arange(-4, 5) / 2.0) ** 2); kk /= kk.sum()
        a = np.maximum(np.convolve(np.pad(a, 4, mode="edge"), kk, mode="valid"), np.array(angs, float))
        pb = tgt.pose.bones[arm]
        base = []
        for f in frames:
            bpy.context.scene.frame_set(f); base.append(pb.rotation_quaternion.copy())
        for f, q, ang in zip(frames, base, a):
            bpy.context.scene.frame_set(f)
            pb.rotation_quaternion = q; bpy.context.view_layer.update()
            rt, fw = _axes(tgt)
            _rot_about(pb, pb.head.copy(), Matrix.Rotation(math.radians(sgn * ang), 3, rt if axk else fw))
            pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
        out[role] = {"closest_before_cm": round(worst * 100, 1), "max_swing_deg": round(float(a.max()), 1)}
    tgt.animation_data.action = None
    log("v3x body guard:", out)
    return out


def wrist_guard(tgt, body, actions, seg, log, min_d=0.035, max_deg=40):
    """fighters_D (2026-12-17): the weapon arm's OWN upper arm / forearm cannot be cleared by body_guard's shoulder swing
    (they swing with the weapon; Vashil's rod butt, 0.25 m below the fist, met his upper arm in 5 clips). Per frame, turn
    the hand about (forearm x rod axis) - opening the angle between rod and forearm - by the least angle that keeps those
    arm vertices >= min_d from the weapon; dilated + smoothed like body_guard, keyed on the hand bone."""
    arm, hand = _names_now(tgt)
    P0 = _co(body); mask = seg["spear"]
    bvh, _ = _bvh(body, P0, mask)
    lo = P0[mask].min(axis=0) - 0.08; hi = P0[mask].max(axis=0) + 0.08
    dom = _dom(body); S_ = C["side"]
    _fb = tgt.data.bones[hand].parent; _own = {_fb.name, _fb.parent.name}     # forearm + upper arm, whatever the naming
    allb = ~(seg["rigid"] | seg["warm"])
    own = np.array([d in _own for d in dom]) & allb
    tip0 = np.asarray(P0[seg["tip"]]).reshape(-1, 3).mean(axis=0); butt0 = np.asarray(P0[seg["butt"]]).reshape(-1, 3).mean(axis=0)
    hr = tgt.data.bones[hand].matrix_local
    dg = bpy.context.evaluated_depsgraph_get()
    out = {}
    for role, act in actions.items():
        _use(tgt, act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        frames = list(range(f0, f1 + 1)); data = []; axes = []; worst = 9.0
        for f in frames:
            bpy.context.scene.frame_set(f)
            ob = body.evaluated_get(dg); me = ob.to_mesh()
            co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear()
            co = co.reshape(-1, 3)
            pbh = tgt.pose.bones[hand]
            Mh = np.array(pbh.matrix @ hr.inverted())
            d0, n0 = _bodyclear(bvh, lo, hi, co[own], np.linalg.inv(Mh))
            worst = min(worst, d0)
            hp = np.array(pbh.head); fore = hp - np.array(pbh.parent.head); fore /= np.linalg.norm(fore)
            rod = Mh[:3, :3] @ (tip0 - butt0); rod /= np.linalg.norm(rod)
            ax = np.cross(fore, rod); n_ = np.linalg.norm(ax)
            ax = ax / n_ if n_ > 1e-4 else np.cross(fore, [0, 0, 1.0]) / max(np.linalg.norm(np.cross(fore, [0, 0, 1.0])), 1e-6)
            axes.append(ax); data.append((co[allb], Mh, hp, ax, d0))
        if worst >= min_d:
            continue
        best = None
        for sgn in (1, -1):
            angs = []
            for Oa, Mh, hp, ax, d0 in data:
                if d0 >= min_d:
                    angs.append(0); continue
                a_ok, a_best, d_best = None, 0, -9
                for ang in range(2, max_deg + 1, 2):     # the whole body must stay clear, not only the own arm
                    R = np.array(Matrix.Rotation(math.radians(sgn * ang), 4, Vector(ax)))
                    T = np.eye(4); T[:3, 3] = hp; Ti = np.eye(4); Ti[:3, 3] = -hp
                    dd = _bodyclear(bvh, lo, hi, Oa, np.linalg.inv(T @ R @ Ti @ Mh))[0]
                    if dd >= min_d:
                        a_ok = ang; break
                    if dd > d_best:
                        d_best, a_best = dd, ang
                angs.append(a_ok if a_ok is not None else a_best + 1000)   # +1000 marks "no clear angle"
            sc = (sum(x >= 1000 for x in angs), max(angs), sum(angs))
            if best is None or sc < best[0]:
                best = (sc, sgn, angs)
        sc, sgn, angs = best
        unres = sc[0]; angs = [x - 1000 if x >= 1000 else x for x in angs]
        a0 = np.array(angs, float)
        a = np.array([a0[max(0, i - 2):i + 3].max() for i in range(len(a0))])
        kk = np.exp(-0.5 * (np.arange(-3, 4) / 1.5) ** 2); kk /= kk.sum()
        a = np.maximum(np.convolve(np.pad(a, 3, mode="edge"), kk, mode="valid"), a0)
        pb = tgt.pose.bones[hand]
        base = []
        for f in frames:
            bpy.context.scene.frame_set(f); base.append(pb.rotation_quaternion.copy())
        for f, q, ang, ax in zip(frames, base, a, axes):
            bpy.context.scene.frame_set(f)
            pb.rotation_quaternion = q; bpy.context.view_layer.update()
            if ang > 0:
                _rot_about(pb, pb.head.copy(), Matrix.Rotation(math.radians(sgn * ang), 3, Vector(ax)))
            pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
        out[role] = {"own_arm_closest_before_cm": round(worst * 100, 1), "max_wrist_turn_deg": round(float(sgn * a.max()), 1),
                     "frames_without_clear_angle": int(unres)}
    tgt.animation_data.action = None
    log("v3x wrist guard:", out)
    return out


def measure(tgt, body, actions, seg, hand_r, forearm_l, log, step=1):
    arm, hand = _names_now(tgt)
    P0 = _co(body); mask = seg["spear"]
    bvh, nf = _bvh(body, P0, mask)
    lo = P0[mask].min(axis=0) - 0.06; hi = P0[mask].max(axis=0) + 0.06
    others = ~(seg["rigid"] | seg["warm"])
    hr = tgt.data.bones[hand].matrix_local
    res = {"_info": {"weapon_faces": nf, "weapon_verts": int(mask.sum()), "fist_verts": int(seg["fist"].sum()),
                     "kind": C["kind"], "side": C["side"]}}
    dg = bpy.context.evaluated_depsgraph_get()
    who = {}; dom = _dom(body); res["_inside_who"] = who
    for role, act in actions.items():
        _use(tgt, act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        rows, tips, butts = [], [], []
        for f in range(f0, f1 + 1, step):
            bpy.context.scene.frame_set(f)
            ob = body.evaluated_get(dg); me = ob.to_mesh()
            co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); ob.to_mesh_clear()
            co = co.reshape(-1, 3)
            Mh = np.array(tgt.pose.bones[hand].matrix @ hr.inverted())
            d, n_in = _bodyclear(bvh, lo, hi, co[others], np.linalg.inv(Mh))
            if n_in and role not in who:      # which body parts are inside (first offending frame per clip)
                inv = np.linalg.inv(Mh); gi = np.nonzero(others)[0]
                loc = co[others] @ inv[:3, :3].T + inv[:3, 3]
                box = np.all((loc > lo) & (loc < hi), axis=1)
                hit = [int(gi[i]) for i in np.nonzero(box)[0] if _inside(bvh, loc[i:i + 1])]
                u, n = np.unique(dom[hit], return_counts=True)
                who[role] = {"frame": f, "groups": {str(a): int(b) for a, b in zip(u, n)}}
            if 0 <= d < 0.03 and (role + "_near") not in who or (0 <= d < who.get(role + "_near", {}).get("d", 9)):
                # fighters_D diagnostic: which body part comes nearest when clearance < 3 cm
                inv = np.linalg.inv(Mh); gi = np.nonzero(others)[0]
                loc = co[others] @ inv[:3, :3].T + inv[:3, 3]
                box = np.nonzero(np.all((loc > lo) & (loc < hi), axis=1))[0]
                dd = [(_clear(bvh, loc[i:i + 1]), int(gi[i])) for i in box]
                if dd:
                    m_ = min(dd); who[role + "_near"] = {"d": round(m_[0], 4), "frame": f, "group": str(dom[m_[1]])}
            tips.append(co[seg["tip"]].copy()); butts.append(co[seg["butt"]].copy())
            rows.append((d, n_in, float(co[~seg["rigid"], 2].min()), float(co[seg["rigid"], 2].min())))
        tips = np.array(tips); butts = np.array(butts)
        fps = bpy.context.scene.render.fps / step
        spd = lambda a: float((np.linalg.norm(np.diff(a, axis=0), axis=1) * fps).max()) if len(a) > 1 else 0.0
        R = np.array(rows)
        res[role] = {"frames": len(rows),
                     "weapon_to_body_clearance_min_cm": round(float(R[:, 0].min()) * 100, 2),
                     "body_verts_inside_weapon_max": int(R[:, 1].max()),
                     "body_lowest_cm": [round(R[:, 2].min() * 100, 1), round(R[:, 2].max() * 100, 1)],
                     "weapon_lowest_cm": round(R[:, 3].min() * 100, 1),
                     "weapon_top_speed_max_mps": round(spd(tips), 2), "weapon_top_jitter_max_cm": round(_hf(tips) * 100, 2),
                     "weapon_bottom_jitter_max_cm": round(_hf(butts) * 100, 2),
                     "tip_path": tips.round(3).tolist() if role in AUTH[SRC] else None}
        log("v3x check", C.get("_tag", "") + role, {k: v for k, v in res[role].items() if k != "tip_path"}, who.get(role, ""), who.get(role + "_near", ""))
    tgt.animation_data.action = None
    bpy.context.scene.frame_set(0)
    return res


def add_sockets(add_bone, seg, tgt, body, log):
    """VALE sockets the catalog names (after the rename): prop.<side>, the weapon tip sockets"""
    P = _co(body)
    t = C["side"]
    hb = "hand." + t
    a0 = (Vector(P[seg["tip"]]) - Vector(P[seg["butt"]])).normalized()
    if C["kind"] == "knife":
        # 2026-12-18 Rishal: prop.R / prop.L at each knife's handle centre, +Y along the blade (out of the little-finger
        # side), roll from the cutting edge; x_knife_tip_r / _l at the blade tips (on the prop bones, as the old model);
        # x_visor_ridge = the front of the dawnglass visor (accent faces), on the head
        add_bone("prop.R", "hand.R", seg["grip"], a0, roll_ref=seg["n0"])
        add_bone("x_knife_tip_r", "prop.R", Vector(P[seg["tip"]]), a0, length=0.06)
        if "L" in seg:
            L_ = seg["L"]; aL = (Vector(P[L_["tip"]]) - Vector(P[L_["butt"]])).normalized()
            add_bone("prop.L", "hand.L", L_["grip"], aL, roll_ref=L_["n0"])
            add_bone("x_knife_tip_l", "prop.L", Vector(P[L_["tip"]]), aL, length=0.06)
        acc = seg["spearhead"]
        hb_ = tgt.data.bones.get("mixamorig:Head") or tgt.data.bones.get("head")
        hh = tgt.matrix_world @ hb_.head_local
        if acc.any():
            A = P[acc]; vr = Vector((float(A[:, 0].mean()), float(A[:, 1].min()), float(A[:, 2].mean())))
        else:
            vr = hh + Vector((0, -0.10, 0.10))
        add_bone("x_visor_ridge", "head", vr, Vector((0, -1, 0)), length=0.06)
        log("v3x knife sockets: prop.R/L, x_knife_tip_r/l, x_visor_ridge at %s (accent verts %d)" % (tuple(round(x, 3) for x in vr), int(acc.sum())))
        return
    add_bone("prop." + t, hb, seg["grip_now"] if "grip_now" in seg else Vector(P[seg["fist"]].mean(axis=0)), a0,
             roll_ref=Vector((0, -1, 0)))
    if C["kind"] == "bow":
        add_bone("x_bow_tip_l", hb, Vector(P[seg["tip"]]), a0, length=0.06)
        add_bone("x_bow_tip_r", hb, Vector(P[seg["butt"]]), -a0, length=0.06)
        g = Vector(P[seg["fist"]].mean(axis=0))
        # 2026-12-17: the nock sits ON the string at the grip and points from the string through the grip (the arrow's
        # flight), whatever way the bow was modelled (it was a fixed rest -Y, right only by luck of the model's layout)
        if "string_pt" in seg:
            sp_ = Vector(seg["string_pt"]); fl = (g - sp_); fl = (fl - a0 * fl.dot(a0)).normalized()
            add_bone("x_arrow_nock", hb, sp_ + Vector((0, 0, 0.04)), fl, length=0.06)
        else:
            add_bone("x_arrow_nock", hb, g + Vector((0, -0.06, 0.04)), Vector((0, -1, 0)), length=0.06)
        add_bone("x_quiver", "hips", seg["quiver"], Vector((0, 0, 1)), length=0.06)
    elif C["kind"] == "rod":
        add_bone("x_rod_head", hb, Vector(P[seg["tip"]]), a0, length=0.06)
        if C.get("lamp_sockets"):
            # 2026-12-18 Tunlan: x_lamp = the paper lantern's centre (prop verts within 0.22 m of the top), on the hand;
            # x_gesture_r / _l = just past each hand's fingertips (the shadow-casting points), on the hand bones
            tipv = Vector(P[seg["tip"]])
            lan = seg["spear"] & (np.linalg.norm(P - P[seg["tip"]], axis=1) < 0.22)
            add_bone("x_lamp", hb, Vector(P[lan].mean(axis=0)) if lan.any() else tipv - a0 * 0.1, a0, length=0.06)
            for sd, nm in (("R", "Right"), ("L", "Left")):
                b = tgt.data.bones.get("mixamorig:%sHand" % nm) or tgt.data.bones.get("hand." + sd)
                h0 = tgt.matrix_world @ b.head_local; h1 = tgt.matrix_world @ b.tail_local
                d_ = (h1 - h0).normalized()
                add_bone("x_gesture_" + sd.lower(), "hand." + sd, h0 + d_ * 0.20, d_, length=0.06)
        if "_halo" in C and C["_halo"].any():
            Q = _co(body)[C["_halo"]]
            add_bone("x_halo", "head", Vector((float(Q[:, 0].mean()), float(Q[:, 1].mean()), float(Q[:, 2].max()))), Vector((0, 0, 1)), length=0.06)
    else:
        add_bone("x_crook_hook", hb, Vector(P[seg["tip"]]), a0, length=0.06)
        add_bone("x_crook_foot", hb, Vector(P[seg["butt"]]), -a0, length=0.06)
        lan = seg["spearhead"] if seg["spearhead"].any() else (seg["spear"] & (P[:, 2] < P[seg["fist"]][:, 2].min()))
        add_bone("x_lantern", hb, Vector(P[lan].mean(axis=0)), Vector((0, 0, -1)), length=0.06)
    if t == "L":     # the catalog's weapon_r / hand sockets still need a prop.R
        pass
    log("v3x sockets added for", SRC)


# ------------------------------------------------------------------------------------------------ dual (Rishal, 2026-12-18)
# The second knife (left hand) runs through the SAME guards and checks as the weapon: each call below does the right
# knife, then the left one with C["side"] = "L" and seg["L"] (so W_CHAIN / _names_now name the left arm). A guard's
# result keeps the role keys bl_build.py expects (a role touched only by the left pass appears with {"L": ...}).
_floor_guard1, _body_guard1, _wrist_guard1, _measure1 = floor_guard, body_guard, wrist_guard, measure


def _on_left(fn, *a, **k):
    side = C["side"]; C["side"] = "L"; C["_tag"] = "L_"
    try:
        return fn(*a, **k)
    finally:
        C["side"] = side; C.pop("_tag", None)


def _merge(r, l):
    out = dict(r)
    for role, v in l.items():
        out[role] = dict(out.get(role) or {}); out[role]["L"] = v
    return out


def floor_guard(tgt, body, actions, seg, log, *a, **k):
    r = _floor_guard1(tgt, body, actions, seg, log, *a, **k)
    return _merge(r, _on_left(_floor_guard1, tgt, body, actions, seg["L"], log, *a, **k)) if "L" in seg else r


def body_guard(tgt, body, actions, seg, log, *a, **k):
    # dual: each arm's swing can push the other knife / arm back into contact (Rishal's death starts with the arms
    # crossed: one 45 deg swing per arm did not part them), so alternate right / left until both passes are quiet
    if "L" not in seg:
        return _body_guard1(tgt, body, actions, seg, log, *a, **k)
    tot = {}; acts = dict(actions)
    for rnd in range(4):
        r = _body_guard1(tgt, body, acts, seg, log, *a, **k)
        l = _on_left(_body_guard1, tgt, body, acts, seg["L"], log, *a, **k)
        tot = _merge(_merge(tot, r), l) if rnd == 0 else tot
        busy = set(r) | set(l)
        if not busy:
            break
        acts = {x: actions[x] for x in busy}
        log("v3x dual body guard round %d: still moving %s" % (rnd + 1, sorted(busy)))
    return tot


def wrist_guard(tgt, body, actions, seg, log, *a, **k):
    r = _wrist_guard1(tgt, body, actions, seg, log, *a, **k)
    return _merge(r, _on_left(_wrist_guard1, tgt, body, actions, seg["L"], log, *a, **k)) if "L" in seg else r


def measure(tgt, body, actions, seg, hand_r, forearm_l, log, step=1):
    r = _measure1(tgt, body, actions, seg, hand_r, forearm_l, log, step)
    if "L" in seg:
        r["_left"] = _on_left(_measure1, tgt, body, actions, seg["L"], hand_r, forearm_l, log, step)
    return r
