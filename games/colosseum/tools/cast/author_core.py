"""Shared math for the authored clips (tools/cast/author_clips2.py). Runs inside Blender 5.1.

It loads tools/cast/build_clips.py as a library (everything except its trailing main() call) so
the authored clips go through the SAME sampler conventions, measurements and GLB writer as the
92 Mixamo clips -- one output contract, one writer. Nothing in build_clips.py is changed.

Space: glTF world (metres, +Y up, the fighter faces +Z, his left is +X), the X Bot skeleton.
A pose is {bone: local quaternion} + hips position; fk() turns it into world (rot, pos) per bone
using the X Bot REST local translations (exactly what the runtime does: clips carry rotations on
every bone and a translation on Hips only).
"""
import math
from pathlib import Path
from mathutils import Vector, Quaternion, Matrix

HERE = Path(__file__).resolve().parent
_src = (HERE / "build_clips.py").read_text(encoding="utf-8")
_cut = _src.rstrip().rsplit("\nmain()", 1)
assert len(_cut) == 2, "build_clips.py no longer ends with main(); update author_core"
NS = {"__name__": "build_clips_lib", "__file__": str(HERE / "build_clips.py")}
exec(compile(_cut[0], str(HERE / "build_clips.py"), "exec"), NS)

P = NS["P"]
FPS = NS["FPS"]
Y = Vector((0, 1, 0))


# ------------------------------------------------------------------ rest skeleton (X Bot)
def _rest():
    S = NS["sample"]("rest", NS["SS"], "sword and shield idle (4)", {})
    names, parent = S["names"], S["parent"]
    rest_l = NS["to_local"](names, parent, S["rest_w"])
    return S, names, parent, rest_l


GUARD_S, NAMES, PARENT, REST_L = _rest()
CHILDREN = {n: [c for c in NAMES if PARENT[c] == n] for n in NAMES}
HIPS = P + "Hips"
HIPS_REF = NS["hips_ref"]()


def bone_len(b, child):
    return REST_L[P + child][1].length


# ------------------------------------------------------------------ quaternion helpers
def swing_twist(q, axis=Y):
    """q = swing * twist, twist about `axis` (unit)."""
    v = Vector((q.x, q.y, q.z))
    p = axis * v.dot(axis)
    tw = Quaternion((q.w, p.x, p.y, p.z))
    if tw.magnitude < 1e-9:
        tw = Quaternion()
    tw.normalize()
    sw = q @ tw.inverted()
    return sw, tw


def swing_twist_rel(local, rest_local):
    return swing_twist(rest_local.inverted() @ local)


def signed_twist_deg(tw):
    a = 2 * math.atan2(tw.y, tw.w)
    a = (a + math.pi) % (2 * math.pi) - math.pi
    return math.degrees(a)


def qangle(a, b):
    return NS["qangle"](a, b)


def frame_from(x, y):
    """Rotation whose local X,Y map to world x,y (y exact, x orthogonalised)."""
    y = y.normalized()
    x = (x - y * x.dot(y)).normalized()
    z = x.cross(y)
    return Matrix((x, y, z)).transposed().to_quaternion()


def look_rot(a_local, b_local, a_world, b_world):
    """Rotation R with R*b_local = b_world exactly and R*a_local as close to a_world as possible."""
    A = frame_from(a_local, b_local)
    B = frame_from(a_world, b_world)
    return B @ A.inverted()


def knuckle_world(W, side):
    i1 = W[P + side + "HandIndex1"][1]
    p1 = W[P + side + "HandPinky1"][1]
    return (i1 - p1).normalized()


# ------------------------------------------------------------------ FK
def fk(local, hips_pos):
    """local: {name: quaternion}; returns {name: (world_rot, world_pos)} with REST translations."""
    W = {}
    for n in NAMES:
        pn = PARENT[n]
        q = local[n]
        if pn is None:
            W[n] = (q.copy(), hips_pos.copy())
        else:
            pr, pp = W[pn]
            W[n] = (pr @ q, pp + pr @ REST_L[n][1])
    return W


def locals_of(W):
    return {n: v[0] for n, v in NS["to_local"](NAMES, PARENT, W).items()}


def sample_locals(pack, fname, opts=None):
    """Mixamo clip -> list of ({bone: local quat}, hips_pos) on the 30 fps grid (source world frame)."""
    S = NS["sample"]("src", pack, fname, opts or {})
    out = []
    for W in S["frames"]:
        L = NS["to_local"](S["names"], S["parent"], W)
        out.append(({n: L[n][0] for n in NAMES}, L[HIPS][1].copy()))
    return out


# ------------------------------------------------------------------ joint ranges (measured on the packs)
# RANGES[side+bone][comp] = [min, p1, p50, p99, max] in degrees, comp in sx / sz (swing vector
# components in the bone's REST frame) and twist (about the bone's own axis), relative to the
# X Bot rest pose. Measured over every non-death Sword&Shield, Great Sword and Axe clip by
# `author_clips2.py -- --ranges` (cached in _work/authored/ranges.json). "Human range" for an
# authored clip = inside the p1..p99 band the real mocap used (plus a few degrees).
RANGES = {}


def set_ranges(r):
    RANGES.clear()
    RANGES.update(r)


def rel_components(local, bone):
    sw, tw = swing_twist_rel(local, REST_L[bone][0])
    ang = 2 * math.acos(max(-1.0, min(1.0, sw.w)))
    if ang > math.pi:
        ang -= 2 * math.pi
    v = Vector((sw.x, sw.y, sw.z))
    ax = v.normalized() * ang if v.length > 1e-9 else Vector((0, 0, 0))
    return math.degrees(ax.x), math.degrees(ax.z), signed_twist_deg(tw)


BAND = {"Arm": (0, 4), "UpLeg": (0, 4)}   # shoulder / hip: the extremes the mocap reached; elbow, wrist, knee: p1..p99


def _band(key):
    return BAND.get(key.replace("Left", "").replace("Right", ""), (1, 3))


def range_excess(local, key, margin=3.0):
    """Sum of squared degrees outside the mocap band (+margin) for sx, sz, twist."""
    r = RANGES.get(key)
    lo_p, hi_p = _band(key)
    if not r:
        return 0.0
    vals = rel_components(local, P + key)
    e = 0.0
    for v, comp in zip(vals, ("sx", "sz", "twist")):
        lo, hi = r[comp][lo_p] - margin, r[comp][hi_p] + margin
        if v < lo:
            e += (lo - v) ** 2
        elif v > hi:
            e += (v - hi) ** 2
    return e


def range_report(local, key):
    r = RANGES.get(key)
    vals = rel_components(local, P + key)
    out = {}
    lo_p, hi_p = _band(key)
    for v, comp in zip(vals, ("sx", "sz", "twist")):
        lo, hi = r[comp][lo_p], r[comp][hi_p]
        out[comp] = round(v, 1)
        out[comp + "_out"] = round(max(0.0, lo - v, v - hi), 1)
    return out


# ------------------------------------------------------------------ timing curves
def smoothstep(u):
    u = max(0.0, min(1.0, u))
    return u * u * (3 - 2 * u)


EASE = {
    "smooth": smoothstep,
    "linear": lambda u: max(0.0, min(1.0, u)),
    "in": lambda u: max(0.0, min(1.0, u)) ** 2,
    "out": lambda u: 1 - (1 - max(0.0, min(1.0, u))) ** 2,
    # a strike: slow start, fastest at ~65 % of the segment, still moving at the end of it
    "strike": lambda u: (lambda x: (x ** 2) * (2.2 - 1.2 * x))(max(0.0, min(1.0, u))),
    # a thrust: slow out of the chamber, fastest at ~74 % of the way, locks out at zero speed
    "thrust": lambda u: 1 - (1 - max(0.0, min(1.0, u)) ** 3) ** 2,
}


def track(keys, t, ease="smooth"):
    """keys: [(t, value)], value float / Vector / Quaternion; piecewise eased between keys
    (zero velocity at every key unless the segment ease says otherwise). keys may carry a
    third element: the ease of the segment that ENDS at that key."""
    if t <= keys[0][0]:
        return _copy(keys[0][1])
    for i in range(1, len(keys)):
        if t <= keys[i][0]:
            t0, v0 = keys[i - 1][0], keys[i - 1][1]
            t1, v1 = keys[i][0], keys[i][1]
            e = keys[i][2] if len(keys[i]) > 2 else ease
            u = EASE[e]((t - t0) / max(1e-9, t1 - t0))
            return _lerp(v0, v1, u)
    return _copy(keys[-1][1])


def _copy(v):
    return v.copy() if hasattr(v, "copy") else v


def _lerp(a, b, u):
    if isinstance(a, Quaternion):
        return a.slerp(b, u)
    if isinstance(a, Vector):
        return a.lerp(b, u)
    return a + (b - a) * u


def yaw_pitch_roll(yaw=0.0, pitch=0.0, roll=0.0):
    """World-axis rotation: yaw about +Y (+ = turn to his left), pitch about +X (his left axis;
    + = lean FORWARD, the head goes to +Z), roll about +Z (+ = lean to his right... see sign test)."""
    qy = Quaternion(Vector((0, 1, 0)), math.radians(yaw))
    qp = Quaternion(Vector((1, 0, 0)), math.radians(pitch))
    qr = Quaternion(Vector((0, 0, 1)), math.radians(roll))
    return qy @ qp @ qr


def rot_about(v, axis, ang):
    return Quaternion(axis.normalized(), ang) @ v


def perp_ref(u, prefer=Vector((0, -1, 0)), fallback=Vector((0, 0, 1))):
    r = prefer - u * prefer.dot(u)
    if r.length < 0.2:
        r = fallback - u * fallback.dot(u)
    return r.normalized()


def wrap_deg(a):
    return (a + 180.0) % 360.0 - 180.0


# ------------------------------------------------------------------ two-bone IK (arms, legs)
class Limb:
    """Two-bone chain root -> mid -> end (Arm/ForeArm/Hand or UpLeg/Leg/Foot) with a hinge at
    the mid joint whose axis is taken from a reference pose (a bent guard), so the solved
    elbow / knee only ever bends the way the reference bent it (no hyper-extension, no flip).
    swivel phi = angle of the mid joint about the root->end line, measured from `ref_dir`
    projected perpendicular to that line. tau = extra twist of the mid bone about its own axis
    (0 = the reference pose's twist)."""

    def __init__(self, side, kind, Wref):
        s = P + side
        self.side, self.kind = side, kind
        self.root, self.mid, self.end = (s + "Arm", s + "ForeArm", s + "Hand") if kind == "arm" else (s + "UpLeg", s + "Leg", s + "Foot")
        self.a = REST_L[self.mid][1].length
        self.b = REST_L[self.end][1].length
        self.eu = REST_L[self.mid][1].normalized()
        self.ef = REST_L[self.end][1].normalized()
        Ru, Rf = Wref[self.root][0], Wref[self.mid][0]
        S, E, Wp = Wref[self.root][1], Wref[self.mid][1], Wref[self.end][1]
        hw = (E - S).cross(Wp - E).normalized()
        self.hu = Ru.inverted() @ hw
        self.hf = Rf.inverted() @ hw
        if kind == "arm":
            # The weapon frame of the cast bench (viewer.js attachRule, the attach rule the prove lane
            # handed to the runtime): along = hand -> Middle1, blade = knuckle line Pinky1 -> Index1
            # made perpendicular to `along`, grip = hand + 0.075 m along + 0.028 m palm-side. Authoring
            # in this frame means the designed blade direction is the one the player SEES (the raw
            # knuckle line is 8-16 deg off it, depending on the hand's roll).
            k = (REST_L[s + "HandIndex1"][1] - REST_L[s + "HandPinky1"][1]).normalized()
            al = REST_L[s + "HandMiddle1"][1].normalized()
            self.a_local = al
            self.k_local = (k - al * k.dot(al)).normalized()
            palm = al.cross(self.k_local)
            Rrest = GUARD_S["rest_w"][self.end][0]
            if (Rrest @ palm).y > 0:            # palm side is DOWN in the T-pose
                palm = -palm
            self.palm_local = palm
            self.m_local = al * 0.075 + palm * 0.028

    def blade_dir(self, Rh):
        return Rh @ self.k_local

    def grip_point(self, Rh, wrist):
        return wrist + Rh @ self.m_local

    # -- hand orientation from blade direction + roll
    def hand_rot(self, blade, psi_deg, ref=None):
        ref = perp_ref(blade) if ref is None else ref
        aw = ref * math.cos(math.radians(psi_deg)) + blade.cross(ref) * math.sin(math.radians(psi_deg))
        return look_rot(self.a_local, self.k_local, aw, blade)

    def hand_psi(self, Rh, blade):
        ref = perp_ref(blade)
        aw = Rh @ self.a_local
        return math.degrees(math.atan2(aw.dot(blade.cross(ref)), aw.dot(ref)))

    def tip(self, Rh, wrist, length):
        """bench convention: grip point + length along the blade axis."""
        return wrist + Rh @ self.m_local + (Rh @ self.k_local) * length

    def swivel_of(self, W, ref_dir):
        S, E, Wp = W[self.root][1], W[self.mid][1], W[self.end][1]
        u = (Wp - S).normalized()
        r0 = perp_ref(u, ref_dir)
        r1 = u.cross(r0)
        e = E - S
        e = e - u * e.dot(u)
        return math.degrees(math.atan2(e.dot(r1), e.dot(r0)))

    def solve(self, W, target, phi_deg, tau_deg, ref_dir, reach=0.9995):
        """W: world FK of the current pose (root's parent + root joint position). Returns
        (root_local, mid_local, Rmid_world, Rroot_world, elbow_pos, end_pos, clamped_m)."""
        S = W[self.root][1]
        prot = W[PARENT[self.root]][0]
        D = target - S
        d0 = D.length
        lo, hi = abs(self.a - self.b) + 1e-3, (self.a + self.b) * reach
        d = min(max(d0, lo), hi)
        u = D / max(d0, 1e-9)
        r0 = perp_ref(u, ref_dir)
        r1 = u.cross(r0)
        ph = math.radians(phi_deg)
        pdir = r0 * math.cos(ph) + r1 * math.sin(ph)
        ca = (self.a * self.a + d * d - self.b * self.b) / (2 * self.a * d)
        ca = max(-1.0, min(1.0, ca))
        sa = math.sqrt(max(0.0, 1 - ca * ca))
        E = S + (u * ca + pdir * sa) * self.a
        Wn = S + u * d
        ud = (E - S) / self.a
        fd = (Wn - E).normalized()
        hw = ud.cross(fd)
        if hw.length < 1e-6:
            hw = pdir.cross(u)
        hw.normalize()
        Ru = look_rot(self.hu, self.eu, hw, ud)
        Rf = look_rot(self.hf, self.ef, hw, fd) @ Quaternion(self.ef, math.radians(tau_deg))
        return prot.inverted() @ Ru, Ru.inverted() @ Rf, Rf, Ru, E, Wn, max(0.0, d0 - d)


# ------------------------------------------------------------------ composition
TORSO = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "RightShoulder"]
SPINE_W = {"Spine": 0.30, "Spine1": 0.35, "Spine2": 0.35}
FINGERS = [n for n in NAMES if "Hand" in n and not n.endswith("Hand")]


def guard_base(pack, fname, frame=0):
    fr = sample_locals(pack, fname)
    L0, h0 = fr[frame]
    return lambda t: ({k: v.copy() for k, v in L0.items()}, h0.copy()), fr


def scaled_ypr(ypr, k):
    return yaw_pitch_roll(ypr[0] * k, ypr[1] * k, ypr[2] * k)


def dir_slerp(a, b, u):
    q = a.rotation_difference(b)
    return Quaternion().slerp(q, u) @ a


def dir_track(keys, t, ease="smooth"):
    if t <= keys[0][0]:
        return keys[0][1].normalized()
    for i in range(1, len(keys)):
        if t <= keys[i][0]:
            t0, v0 = keys[i - 1][0], keys[i - 1][1]
            t1, v1 = keys[i][0], keys[i][1]
            e = keys[i][2] if len(keys[i]) > 2 else ease
            return dir_slerp(v0.normalized(), v1.normalized(), EASE[e]((t - t0) / max(1e-9, t1 - t0)))
    return keys[-1][1].normalized()


def foot_frames(W, side):
    s = P + side
    Rf, ank = W[s + "Foot"]
    Rt, toe = W[s + "ToeBase"]
    fwd = toe - ank
    fwd.y = 0
    return Rf, ank, Rt, toe, fwd.normalized()


class Composer:
    """Builds a clip frame by frame on the X Bot:
       base pose (a guard frame or a warped mocap clip)
       -> torso deltas (hips offset/rotation, spine twist+lean, head stabilised, clavicle drive)
       -> legs by two-bone IK to designed foot paths (planted feet stay fixed in the world)
       -> arms by two-bone IK to designed wrist paths + blade directions (hand roll, elbow swivel
          and forearm twist chosen per frame inside the mocap joint ranges, continuous).
       Fingers always keep the base pose (the gripping guard hand)."""

    def __init__(self, spec):
        self.spec = spec
        self.T = spec["seconds"]
        self.n = int(round(self.T * FPS)) + 1
        self.base = spec["base"]
        L0, h0 = self.base(0.0)
        self.W0 = fk(L0, h0)              # the pose the clip starts on (guard)
        Le, he = self.base(self.T)
        self.We = fk(Le, he)
        self.limbs = {}
        for side in ("Left", "Right"):
            self.limbs["arm" + side] = Limb(side, "arm", spec.get("arm_ref", self.W0))
            self.limbs["leg" + side] = Limb(side, "leg", spec.get("leg_ref", self.W0))
        self.report = {"leg_clamp_m": 0.0, "hips_drop_m": 0.0, "arm_clamp_m": {}, "range_out_deg": {}}

    # ---------------- torso
    def torso(self, t, L, hips):
        sp = self.spec
        hips = hips + track(sp.get("hips_off", [(0, Vector())]), t)
        Wb = fk(L, hips)
        dh = yaw_pitch_roll(*track(sp.get("hips_rot", [(0, Vector())]), t))
        sv = track(sp.get("spine", [(0, Vector())]), t)
        wr = {}
        cum = dh
        wr["Hips"] = cum @ Wb[HIPS][0]
        for b in ("Spine", "Spine1", "Spine2"):
            cum = scaled_ypr(sv, SPINE_W[b]) @ cum
            wr[b] = cum @ Wb[P + b][0]
        keep = sp.get("head_keep", 0.75)
        hx = yaw_pitch_roll(*track(sp.get("head", [(0, Vector())]), t))
        wr["Neck"] = cum.slerp(Quaternion(), keep * 0.5) @ Wb[P + "Neck"][0]
        wr["Head"] = hx @ cum.slerp(Quaternion(), keep) @ Wb[P + "Head"][0]
        for side in ("Left", "Right"):
            cl = sp.get("clav", {}).get(side)
            d = yaw_pitch_roll(*track(cl, t)) if cl else Quaternion()
            wr[side + "Shoulder"] = d @ cum @ Wb[P + side + "Shoulder"][0]
        par = {"Hips": None, "Spine": "Hips", "Spine1": "Spine", "Spine2": "Spine1", "Neck": "Spine2", "Head": "Neck",
               "LeftShoulder": "Spine2", "RightShoulder": "Spine2"}
        for b, pb in par.items():
            L[P + b] = wr[b] if pb is None else wr[pb].inverted() @ wr[b]
        return L, hips

    # ---------------- feet targets
    def foot_target(self, side, t):
        """ankle position + foot rotation + toe rotation in the world, from the start pose's
        foot moved by the designed steps and heel/toe pitch."""
        fs = self.spec.get("feet", {}).get(side)
        Rf, ank, Rt, toe, fwd = foot_frames(self.W0, side)
        disp, lift = Vector((0, 0, 0)), 0.0
        if fs:
            for st in fs.get("steps", []):
                t0, t1, D, h = st[:4]
                u = (t - t0) / (t1 - t0)
                e = st[4] if len(st) > 4 else "smooth"
                disp = disp + D * EASE[e](u)
                if 0 < u < 1:
                    lift += h * math.sin(math.pi * u)
            yaw = track(fs["yaw"], t) if fs.get("yaw") else 0.0
        else:
            yaw = 0.0
        qy = Quaternion(Vector((0, 1, 0)), math.radians(yaw))
        ank_w = toe + disp + qy @ (ank - toe)
        Rf_w = qy @ Rf
        Rt_w = qy @ Rt
        toe_w = toe + disp
        fwd_w = qy @ fwd
        heel = track(fs["heel"], t) if fs and fs.get("heel") else 0.0      # + = heel up, pivot on the toe joint
        if abs(heel) > 1e-6:
            lat = Vector((0, 1, 0)).cross(fwd_w).normalized()
            qp = Quaternion(lat, -math.radians(heel))
            if (qp @ (ank_w - toe_w)).y < (ank_w - toe_w).y and heel > 0:
                qp = Quaternion(lat, math.radians(heel))
            ank_w = toe_w + qp @ (ank_w - toe_w)
            Rf_w = qp @ Rf_w
        lv = Vector((0, lift, 0))
        return ank_w + lv, Rf_w, Rt_w, fwd_w

    def legs(self, L, hips, t):
        W = fk(L, hips)
        clamp = 0.0
        for side in ("Left", "Right"):
            if self.spec.get("legs", "ik") != "ik":
                continue
            limb = self.limbs["leg" + side]
            ank, Rf_w, Rt_w, fwd_w = self.foot_target(side, t)
            phi = self.leg_phi[side]
            Lr, Lm, Rm, Rr, E, Wn, cl = limb.solve(W, ank, phi, 0.0, fwd_w)
            clamp = max(clamp, cl)
            L[limb.root], L[limb.mid] = Lr, Lm
            L[limb.end] = Rm.inverted() @ Rf_w
            L[P + side + "ToeBase"] = Rf_w.inverted() @ Rt_w
        return L, clamp

    def hips_drop_needed(self, L, hips, t, frac=0.975):
        W = fk(L, hips)
        need = 0.0
        for side in ("Left", "Right"):
            limb = self.limbs["leg" + side]
            ank = self.foot_target(side, t)[0]
            Hj = W[limb.root][1]
            Lm = (limb.a + limb.b) * frac
            dh = math.hypot(Hj.x - ank.x, Hj.z - ank.z)
            dy = Hj.y - ank.y
            if dh >= Lm:
                need = max(need, dy + 0.3)
            else:
                need = max(need, dy - math.sqrt(Lm * Lm - dh * dh))
        return max(0.0, need)

    # ---------------- arms
    def arm_search_grip(self, side, limb, W, grip, blade, prev, anchor, w_anchor, fore_ref, fix_tau, wide):
        """As arm_search, but the target is the GRIP point (mid(Hand, Middle1), the bench / manifest
        grip) on a weapon line: the wrist follows from the hand roll, so the arm is re-solved per roll."""
        best = None
        wc = self.spec.get("arm_cont", 0.6)
        wf = self.spec["arms"][side].get("fore_w", 0.5)
        passes = ((15.0, 12), (5.0, 3), (1.5, 3)) if wide else ((4.0, 5), (1.0, 3))
        for step, half in passes:
            c0 = best[1] if best else prev
            for k in range(-half, half + 1):
                psi = c0[2] + k * step
                Rh = limb.hand_rot(blade, psi)
                wrist = grip - Rh @ limb.m_local
                cpsi = wc * wrap_deg(psi - prev[2]) ** 2 + (w_anchor * wrap_deg(psi - anchor[2]) ** 2 if w_anchor > 0 else 0.0)
                for i in range(-half, half + 1):
                    phi = c0[0] + i * step
                    taus = [fix_tau] if fix_tau is not None else [c0[1] + j * step for j in range(-half, half + 1)]
                    for tau in taus:
                        if abs(tau) > 120:
                            continue
                        Lr, Lm, Rm, Rr, E, Wn, cl = limb.solve(W, wrist, phi, tau, self.arm_refdir[side])
                        c = cpsi + range_excess(Lr, side + "Arm") + range_excess(Lm, side + "ForeArm") + range_excess(Rm.inverted() @ Rh, side + "Hand")
                        c += 4000.0 * cl * cl
                        if fore_ref is not None:
                            c += wf * math.degrees((Wn - E).normalized().angle(fore_ref)) ** 2
                        c += wc * (wrap_deg(phi - prev[0]) ** 2 + (tau - prev[1]) ** 2)
                        if w_anchor > 0:
                            c += w_anchor * (wrap_deg(phi - anchor[0]) ** 2 + (tau - anchor[1]) ** 2)
                        if best is None or c < best[0]:
                            best = (c, (phi, tau, psi))
        return best

    def arm_search(self, side, limb, W, target, blade, Rh_fixed, prev, anchor, w_anchor, fore_ref, fix_tau=None, wide=False):
        """Coarse-to-fine search of (swivel phi, forearm twist tau, hand roll psi) in a window
        around the previous frame's solution: joint-range excess + continuity + anchoring."""
        best = None
        free_psi = Rh_fixed is None
        wc = self.spec.get("arm_cont", 0.6)
        wf = self.spec["arms"][side].get("fore_w", 0.5)
        if self.spec["arms"][side].get("grip"):
            return self.arm_search_grip(side, limb, W, target, blade, prev, anchor, w_anchor, fore_ref, fix_tau, wide)
        passes = ((15.0, 12), (4.0, 4), (1.0, 4)) if wide else ((4.0, 6), (1.0, 4))
        for step, half in passes:
            c0 = best[1] if best else prev
            for i in range(-half, half + 1):
                phi = c0[0] + i * step
                taus = [fix_tau] if fix_tau is not None else [c0[1] + j * step for j in range(-half, half + 1)]
                for tau in taus:
                    if abs(tau) > 120:
                        continue
                    Lr, Lm, Rm, Rr, E, Wn, cl = limb.solve(W, target, phi, tau, self.arm_refdir[side])
                    base = range_excess(Lr, side + "Arm") + range_excess(Lm, side + "ForeArm")
                    if fore_ref is not None:
                        base += wf * math.degrees((Wn - E).normalized().angle(fore_ref)) ** 2
                    base += wc * (wrap_deg(phi - prev[0]) ** 2 + (tau - prev[1]) ** 2)
                    if w_anchor > 0:
                        base += w_anchor * (wrap_deg(phi - anchor[0]) ** 2 + (tau - anchor[1]) ** 2)
                    if best is not None and base >= best[0]:
                        continue
                    Rmi = Rm.inverted()
                    psis = [c0[2] + k * step for k in range(-half, half + 1)] if free_psi else [c0[2]]
                    for psi in psis:
                        Rh = Rh_fixed if Rh_fixed is not None else limb.hand_rot(blade, psi)
                        c = base + range_excess(Rmi @ Rh, side + "Hand") + wc * wrap_deg(psi - prev[2]) ** 2
                        if w_anchor > 0:
                            c += w_anchor * wrap_deg(psi - anchor[2]) ** 2
                        if best is None or c < best[0]:
                            best = (c, (phi, tau, psi))
        return best

    def arm_targets(self, side, t, W):
        """-> (wrist_target, blade or None, Rh_fixed or None, fore_ref or None)"""
        a = self.spec["arms"][side]
        return a["fn"](self, t, W)

    # ---------------- main
    def run(self):
        sp, n = self.spec, self.n
        ts = [k / FPS for k in range(n)]
        # leg swivel from the start pose, measured against the foot's forward direction
        self.leg_phi = {}
        for side in ("Left", "Right"):
            limb = self.limbs["leg" + side]
            self.leg_phi[side] = limb.swivel_of(self.W0, foot_frames(self.W0, side)[4])
        # elbow swivel reference: a direction the shoulder->wrist line never points along in
        # these clips (behind and outside the shoulder), so the swivel angle stays continuous
        self.arm_refdir = {"Left": Vector((0, 1, 1)).normalized(), "Right": Vector((-1, 0, -1)).normalized()}
        self.arm_refdir.update(sp.get("arm_refdir", {}))
        # pass 1: torso + hips drop for leg reach
        poses = []
        drops = []
        for t in ts:
            L, h = self.base(t)
            L, h = self.torso(t, L, h)
            poses.append((L, h))
            drops.append(self.hips_drop_needed(L, h, t) if sp.get("legs", "ik") == "ik" else 0.0)
        if max(drops) > 0:
            r = 4
            dil = [max(drops[max(0, i - r):i + r + 1]) for i in range(n)]
            sm = NS["gauss_smooth"](dil, 2.0)
            env = [smoothstep(min(t, self.T - t) / 0.1) for t in ts]       # the ends stay ON the guard
            drops = [max(a * e, b) for a, b, e in zip(sm, drops, env)]
        self.report["hips_drop_m"] = round(max(drops), 3)
        # pass 2: legs
        lc = 0.0
        for k, t in enumerate(ts):
            L, h = poses[k]
            h = h - Vector((0, drops[k], 0))
            L, c = self.legs(L, h, t)
            lc = max(lc, c)
            poses[k] = (L, h)
        self.report["leg_clamp_m"] = round(lc, 4)
        self.poses = poses
        # pass 3: arms, per side, continuous parameter search anchored to the start/end pose
        self.arm_params = {}
        for side in ("Right", "Left"):
            a = sp.get("arms", {}).get(side)
            if not a:
                continue
            limb = self.limbs["arm" + side]
            Wg0, Wge = self.W0, self.We
            g0 = (limb.swivel_of(Wg0, self.arm_refdir[side]), 0.0, limb.hand_psi(Wg0[limb.end][0], limb.blade_dir(Wg0[limb.end][0])))
            ge = (limb.swivel_of(Wge, self.arm_refdir[side]), 0.0, limb.hand_psi(Wge[limb.end][0], limb.blade_dir(Wge[limb.end][0])))
            anc = a.get("anchor", "guard")      # "guard" (start/end pose's own arm), "none", or (start, end) params
            if isinstance(anc, (tuple, list)):
                g0, ge = tuple(anc[0]), tuple(anc[1])
            use_anchor = anc != "none"
            prev = g0
            params, outs, clamp = [], [], 0.0
            for k, t in enumerate(ts):
                L, h = poses[k]
                W = fk(L, h)
                target, blade, Rh_fixed, fore_ref = self.arm_targets(side, t, W)
                d0, d1 = t, self.T - t
                anchor = g0 if d0 <= d1 else ge
                u = min(d0, d1) / a.get("anchor_s", 0.12)
                w_anchor = 30.0 * max(0.0, 1 - u) ** 2 if use_anchor else 0.0
                best = self.arm_search(side, limb, W, target, blade, Rh_fixed, prev, anchor, w_anchor, fore_ref,
                                       fix_tau=a.get("fix_tau"), wide=(k == 0 and not use_anchor))
                prev = best[1]
                params.append(best[1])
            # smooth the parameter tracks (no frame-to-frame jitter), then pin the first / last
            # frames EXACTLY on the guard's own parameters (taper over anchor_s) so the clip
            # starts and ends on the guard pose bit for bit.
            m = max(1, int(round(a.get("anchor_s", 0.12) * FPS)))
            loop = sp.get("loop", False)
            for j in range(3):
                col = NS["unwrap"]([math.radians(p[j]) for p in params]) if j != 1 else [math.radians(p[j]) for p in params]
                if loop:        # periodic smoothing: wrap the track around the seam
                    pad = 6
                    ext = col[-pad - 1:-1] + col + col[1:pad + 1]
                    col = NS["gauss_smooth"](ext, a.get("smooth", 1.2))[pad:pad + n]
                else:
                    col = NS["gauss_smooth"](col, a.get("smooth", 1.2))
                col = [math.degrees(c) for c in col]
                if use_anchor:
                    e0 = wrap_deg(g0[j] - col[0]) if j != 1 else g0[j] - col[0]
                    e1 = wrap_deg(ge[j] - col[-1]) if j != 1 else ge[j] - col[-1]
                    for i in range(n):
                        col[i] += e0 * (1 - smoothstep(i / m)) + e1 * (1 - smoothstep((n - 1 - i) / m))
                params = [tuple(col[i] if jj == j else params[i][jj] for jj in range(3)) for i in range(n)]
            rep = {"max_range_out_deg": {}, "frames": []}
            for k, t in enumerate(ts):
                L, h = poses[k]
                W = fk(L, h)
                target, blade, Rh_fixed, fore_ref = self.arm_targets(side, t, W)
                phi, tau, psi = params[k]
                Rh = Rh_fixed if Rh_fixed is not None else limb.hand_rot(blade, psi)
                if a.get("grip"):
                    target = target - Rh @ limb.m_local
                Lr, Lm, Rm, Rr, E, Wn, cl = limb.solve(W, target, phi, tau, self.arm_refdir[side])
                L[limb.root], L[limb.mid], L[limb.end] = Lr, Lm, Rm.inverted() @ Rh
                clamp = max(clamp, cl)
                fr = {"t": round(t, 3), "phi_tau_psi": [round(x, 1) for x in params[k]]}
                for key, loc in ((side + "Arm", Lr), (side + "ForeArm", Lm), (side + "Hand", L[limb.end])):
                    rr = range_report(loc, key)
                    o = max(rr["sx_out"], rr["sz_out"], rr["twist_out"])
                    rep["max_range_out_deg"][key] = max(rep["max_range_out_deg"].get(key, 0.0), o)
                    fr[key[len(side):]] = [rr["sx"], rr["sz"], rr["twist"], o]
                fr["clamp"] = round(cl, 3)
                rep["frames"].append(fr)
            rep["clamp_m"] = round(clamp, 4)
            rep["params_first_last"] = [[round(x, 1) for x in params[0]], [round(x, 1) for x in params[-1]]]
            self.report["arm" + side] = rep
            self.arm_params[side] = params
        self.poses = poses
        self.frames = [fk(L, h) for L, h in poses]
        return self.frames

