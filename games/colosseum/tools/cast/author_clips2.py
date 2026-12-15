"""Authored gladiator clips the Mixamo packs do not contain (lane "authored-clips").

Run (Blender 5.1, headless, from games/colosseum):
  "C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe" --background ^
      --python tools/cast/author_clips2.py -- [clip ...] [--ranges] [--merge-only]

  no names      = every clip in SPECS
  --ranges      = re-measure the mocap joint ranges (cached in _work/authored/ranges.json)
  --merge-only  = only merge assets/cast/clips/authored.json into manifest.json (after a
                  build_clips.py run, whose write_manifest() rebuilds the manifest from its own
                  CLIPS list and would drop these entries)

Method (tools/cast/README.md "Authored clips"): every clip starts and ends on a guard idle frame
of the Mixamo pack, the torso is driven by eased hips/spine/clavicle deltas on top of that
guard, the legs by two-bone IK to designed foot paths (a planted foot never moves in the world),
the arms by two-bone IK to designed wrist paths and blade directions with the elbow swivel,
forearm twist and hand roll searched per frame inside the joint ranges the real mocap uses.
Fingers keep the guard's grip on every frame. Output goes through build_clips.py's own build()
and GLB writer (loaded as a library by author_core.py): same file format, same measurements.

Outputs: assets/cast/clips/<name>.glb, assets/cast/clips/authored.json (the authored manifest
records, committed), the merged manifest.json, _work/authored/<name>_report.json.
"""
import sys, json, math, hashlib, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import author_core as AC
from author_core import Vector, Quaternion, P, FPS

NS = AC.NS
GAME = HERE.parent.parent
CLIPDIR = GAME / "assets" / "cast" / "clips"
WORK = HERE / "_work" / "authored"
WORK.mkdir(parents=True, exist_ok=True)
NS["WORK"] = WORK / "clips"            # build() caches its record here, not in _work/clips
NS["HIPS_REF"] = AC.HIPS_REF
AUTH_JSON = CLIPDIR / "authored.json"

V = lambda x, y, z: Vector((x, y, z))


def log(*a):
    print("[author]", " ".join(str(x) for x in a), flush=True)


# ------------------------------------------------------------------ mocap joint ranges
def measure_ranges():
    acc = {}
    for nm, (pack, fname, action, classes, opts) in NS["CLIPS"].items():
        if pack not in (NS["SS"], NS["GS"], NS["AX"]) or "death" in nm:
            continue
        for L, h in AC.sample_locals(pack, fname, opts):
            for side in ("Left", "Right"):
                for b in ("Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot"):
                    sx, sz, tw = AC.rel_components(L[P + side + b], P + side + b)
                    d = acc.setdefault(side + b, {"sx": [], "sz": [], "twist": []})
                    d["sx"].append(sx); d["sz"].append(sz); d["twist"].append(tw)
        log("ranges", nm)

    def pct(a, p):
        s = sorted(a)
        return round(s[min(len(s) - 1, int(p * len(s)))], 1)
    out = {k: {c: [pct(v, 0), pct(v, 0.01), pct(v, 0.5), pct(v, 0.99), pct(v, 1.0)] for c, v in d.items()} for k, d in acc.items()}
    (WORK / "ranges.json").write_text(json.dumps(out, indent=1))
    return out


# ------------------------------------------------------------------ guards (start/end poses)
GUARDS = {}


def guard(key):
    if key == "pole":                    # frame 0 of the authored guard_2h_polearm (composed once, cached)
        if "pole" not in GUARDS:
            comp = AC.Composer(spec_guard_2h_polearm())
            comp.run()
            L0, h0 = comp.poses[0]
            GUARDS["pole"] = (lambda t: ({k: v.copy() for k, v in L0.items()}, h0.copy()), None)
        return GUARDS["pole"][0]
    if key not in GUARDS:
        src = {"ss": (NS["SS"], "sword and shield idle (4)"), "gs": (NS["GS"], "great sword idle"),
               "ax": (NS["AX"], "standing idle")}[key]
        fn, frames = AC.guard_base(*src)
        GUARDS[key] = (fn, frames)
    return GUARDS[key][0]


# ------------------------------------------------------------------ arm target helpers
class Keyed:
    """Arm driven by keyed wrist positions + blade directions. A key value may be a Vector
    (world) or a callable(comp) -> Vector resolved on the torso+legs pose of the clip."""

    def __init__(self, wrist, blade=None, hand=None, fore=None, aim=None):
        """aim = (t0, t1, point_fn, blend_s): between t0 and t1 the blade points from the wrist
        at the aim point (resolved once), so the tip runs on a near-straight line into it."""
        self.wk, self.bk, self.hand, self.fore, self.aim = wrist, blade, hand, fore, aim
        self.res = None

    def resolve(self, comp):
        if self.res is None:
            self.res = ([(k[0], k[1](comp) if callable(k[1]) else k[1]) + tuple(k[2:]) for k in self.wk],
                        [(k[0], k[1](comp) if callable(k[1]) else k[1]) + tuple(k[2:]) for k in self.bk] if self.bk else None,
                        self.aim[2](comp, self) if self.aim else None)
        return self.res

    def __call__(self, comp, t, W):
        wk, bk, aimp = self.resolve(comp)
        target = AC.track(wk, t)
        blade = AC.dir_track(bk, t) if bk else None
        if aimp is not None:
            t0, t1, _, bl = self.aim
            w = AC.smoothstep((t - (t0 - bl)) / bl) * (1 - AC.smoothstep((t - t1) / bl))
            if w > 0:
                blade = AC.dir_slerp(blade, (aimp - target).normalized(), w)
        Rh = self.hand(comp, t, W) if self.hand else None
        fore = self.fore(comp, t, W) if self.fore else None
        return target, blade, Rh, fore


def frame_of(t):
    return int(round(t * FPS))


def Wpose(comp, t):
    """torso+legs pose of the clip at time t (arms still the base pose's)."""
    L, h = comp.poses[frame_of(t)]
    return AC.fk(L, h)


def g_wrist(side, shift=V(0, 0, 0)):
    return lambda comp: comp.W0[P + side + "Hand"][1] + shift


def g_blade(side):
    return lambda comp: comp.limbs["arm" + side].blade_dir(comp.W0[P + side + "Hand"][0])


def hips_rel(t, off):
    return lambda comp: Wpose(comp, t)[AC.HIPS][1] + off


def shoulder_rel(t, side, direction, frac=0.97, extra=V(0, 0, 0)):
    """wrist at `frac` of the arm's full reach from the shoulder joint, along `direction`."""
    def f(comp):
        W = Wpose(comp, t)
        limb = comp.limbs["arm" + side]
        return W[P + side + "Arm"][1] + direction.normalized() * ((limb.a + limb.b) * frac) + extra
    return f


def keep_shield(comp, t, W):
    """left hand: the guard's world rotation turned by part of the hips yaw."""
    return comp.W0[P + "LeftHand"][0]


def keep_fore(comp, t, W):
    W0 = comp.W0
    return (W0[P + "LeftHand"][1] - W0[P + "LeftForeArm"][1]).normalized()


def shield_follow(extra_keys=None):
    """Left (shield) wrist: the guard's wrist carried along with the hips offset."""
    def f(comp):
        return None
    return f


class ShieldArm:
    def __init__(self, extra=None, frac_travel=1.0):
        self.extra = extra or [(0.0, V(0, 0, 0))]
        self.frac = frac_travel

    def __call__(self, comp, t, W):
        W0 = comp.W0
        hips_off = AC.track(comp.spec.get("hips_off", [(0, V(0, 0, 0))]), t)
        target = W0[P + "LeftHand"][1] + hips_off * self.frac + AC.track(self.extra, t)
        return target, None, keep_shield(comp, t, W), keep_fore(comp, t, W)


# ------------------------------------------------------------------ clip specs
def spec_thrust_1h_shield():
    # The guard is a long, deep stance (front and rear leg both at ~92 % of full reach), so the
    # hips cannot travel far with the rear toe planted: the front foot slides 0.15 m forward, the
    # rear leg straightens with the heel up, hips go 0.21 m forward and 6 cm down, the torso turns
    # square (+54 deg) to put the right shoulder behind the blade; then it all snaps back in place.
    T = 1.0
    DF = 0.15                                  # front foot advance (and back on recovery)
    TC, TE, TH, TR = 0.24, 0.42, 0.50, 0.84    # chamber, full extension, end of hold, back in guard-ish
    # The scutum (on the left forearm) sits across the front of the body at x -0.36..+0.30: the
    # sword hand chambers beside the right hip (in front of the shoulder plane, so the elbow only
    # opens), the shield swings 16 cm to his left to open the lane, the wrist drives straight
    # ahead of the shoulder past the shield's right edge and the blade angles a touch inward.
    arm_dir = V(0.02, -0.28, 1.0)              # shoulder -> wrist at full extension: straight ahead, a little down
    b_e = V(0.04, 0.19, 1.0).normalized()      # blade at extension (bench weapon frame): ~11 deg up, a touch inward
    ext = shoulder_rel(TE, "Right", arm_dir, 0.965)
    # Wrist and torso share the "thrust" ease (fastest ~3/4 of the way, lock-out at the end) so
    # the shoulder never overtakes the wrist and the elbow opens progressively (an "in" ease made
    # the elbow fold to 127 deg and then snap open 64 deg in one frame).
    return dict(
        name="thrust_1h_shield", seconds=T, base=guard("ss"), action="attack_thrust",
        classes=["sword_shield", "curved_shield", "spear_shield"], loop=False, strike="R",
        hips_off=[(0, V(0, 0, 0)), (0.14, V(0.0, -0.02, -0.04)), (TE, V(0.02, -0.06, 0.21), "thrust"),
                  (0.56, V(0.02, -0.06, 0.21)), (TR, V(0, -0.02, 0.04)), (T, V(0, 0, 0))],
        hips_rot=[(0, V(0, 0, 0)), (0.14, V(-8, 0, 0)), (TE, V(26, 5, 0), "thrust"), (0.56, V(22, 4, 0)), (TR, V(4, 0, 0)), (T, V(0, 0, 0))],
        spine=[(0, V(0, 0, 0)), (0.14, V(-8, -2, 0)), (TE, V(28, 10, 0), "thrust"), (0.56, V(22, 8, 0)), (TR, V(4, 1, 0)), (T, V(0, 0, 0))],
        head_keep=0.85,
        clav={"Right": [(0, V(0, 0, 0)), (0.14, V(-6, 0, 0)), (TE, V(14, 0, 0), "thrust"), (0.56, V(10, 0, 0)), (TR, V(0, 0, 0)), (T, V(0, 0, 0))]},
        feet={"Left": dict(steps=[(0.06, 0.30, V(0, 0, DF), 0.04), (0.60, 0.84, V(0, 0, -DF), 0.03)]),
              "Right": dict(heel=[(0, 0), (0.10, 0), (0.36, 24), (0.58, 24), (0.80, 0)])},
        arms={"Right": dict(fn=Keyed(
                  wrist=[(0, g_wrist("Right")), (TC, hips_rel(TC, V(-0.34, 0.07, -0.10))),
                         (TE, ext, "thrust"),
                         (TH, shoulder_rel(TH, "Right", arm_dir, 0.975)),
                         (0.66, hips_rel(0.66, V(-0.30, 0.10, 0.06))),     # draw back in front of the shoulder plane
                         (TR, hips_rel(TR, V(-0.34, 0.07, -0.16))), (T, g_wrist("Right"))],
                  blade=[(0, g_blade("Right")), (TC, b_e), (TH, b_e), (TR, V(0.05, 0.9, 0.8)), (T, g_blade("Right"))],
                  aim=(TC, TH + 0.02, lambda comp, kd: ext(comp) + b_e * 0.85, 0.08))),
              "Left": dict(fn=ShieldArm(extra=[(0, V(0, 0, 0)), (TC, V(0.03, 0.0, 0.02)), (TE, V(0.10, 0.02, 0.05), "thrust"),
                                               (0.56, V(0.09, 0.02, 0.05)), (TR, V(0, 0, 0))]), fix_tau=0.0, fore_w=1.5)},
        damage_window=(0.38, 0.48), thrust=True,
    )


def spec_step(name, D, lead, t_lead=(0.02, 0.25), t_trail=(0.10, 0.36), T=0.60, travel_s=0.36, base="ss",
              lean=8.0, dip=(-0.06, -0.08, -0.06), lifts=(0.10, 0.12), classes=None):
    """Quick-step in guard: ground travel D (world, his frame: +X left, +Z forward) in travel_s,
    then settle back onto the guard pose. The trail foot pushes, both feet leave the sand for a
    moment (a 1.4-1.9 m step in 0.36 s is a bound), the lead foot lands first, the trail foot lands
    on its guard spot. Arms, spine and head keep the guard (head stabilised)."""
    trail = "Right" if lead == "Left" else "Left"
    d = D.normalized()
    # lean into the travel: roll for sideways (+roll leans to his right), pitch for fwd/back
    roll = -lean * d.x
    pitch = lean * d.z * 0.6
    ts = travel_s
    return dict(
        name=name, seconds=T, base=guard(base), action=name.replace("_2h", "").replace("_1h", "").replace("step_", "quickstep_"),
        classes=classes or {"ss": ["sword_shield", "curved_shield", "spear_shield"], "gs": ["trident_net", "boss_greatblade"], "pole": ["trident_net"],
                            "ax": ["onehand_heavy", "arm_blade", "dual_swords", "rudis"]}[base], loop=False, strike=None,
        hips_off=[(0, V(0, 0, 0)), (0.06, D * 0.03 + V(0, dip[0], 0), "in"), (ts * 0.55, D * 0.62 + V(0, dip[1], 0), "linear"),
                  (ts, D * 0.98 + V(0, dip[2], 0), "out"), (ts + 0.10, D + V(0, -0.02, 0)), (T, D)],
        hips_rot=[(0, V(0, 0, 0)), (ts * 0.5, V(0, pitch * 0.5, roll * 0.5)), (ts + 0.1, V(0, 0, 0)), (T, V(0, 0, 0))],
        spine=[(0, V(0, 0, 0)), (ts * 0.5, V(0, pitch, roll)), (ts + 0.12, V(0, -pitch * 0.2, -roll * 0.2)), (T, V(0, 0, 0))],
        head_keep=0.9,
        feet={lead: dict(steps=[(t_lead[0], t_lead[1], D, lifts[0])]),
              # the trail foot is snatched off the sand and catches up with the hips ("out" ease:
              # fastest at lift-off), or it would hang far behind them and force a deep squat
              trail: dict(steps=[(t_trail[0], t_trail[1], D, lifts[1], "out")],
                          heel=[(0, 0), (max(0.0, t_trail[0] - 0.08), 0), (t_trail[0], 18), (t_trail[0] + 0.1, 8), (t_trail[1], 0)])},
        arms={},
        base_desc=f"{base} guard idle frame 0",
    )


def spec_parry_beat():
    """A short sharp beat of the blade across the body (his right -> left) that knocks an incoming
    cut aside, then straight back to guard. The feet stay planted, the hips turn a little into it,
    the shield arm makes room (pulls in toward his left). ~0.40 s."""
    T = 0.40
    TK, TB = 0.08, 0.17                        # cock end, beat end
    return dict(
        name="parry_beat", seconds=T, base=guard("ss"), action="parry_beat",
        classes=["sword_shield", "curved_shield", "spear_shield"], loop=False, strike="R",
        hips_off=[(0, V(0, 0, 0)), (TK, V(0, -0.01, 0.0)), (TB, V(0.01, -0.03, 0.04), "out"), (T, V(0, 0, 0))],
        hips_rot=[(0, V(0, 0, 0)), (TK, V(-4, 0, 0)), (TB, V(10, 2, 0), "out"), (T, V(0, 0, 0))],
        spine=[(0, V(0, 0, 0)), (TK, V(-6, 0, 0)), (TB, V(16, 3, 0), "out"), (T, V(0, 0, 0))],
        head_keep=0.9,
        clav={"Right": [(0, V(0, 0, 0)), (TB, V(8, 0, 0), "out"), (T, V(0, 0, 0))]},
        arms={"Right": dict(fn=Keyed(
                  wrist=[(0, g_wrist("Right")), (TK, hips_rel(TK, V(-0.40, 0.20, 0.06))),
                         (TB, hips_rel(TB, V(-0.12, 0.27, 0.50)), "out"), (T, g_wrist("Right"))],
                  blade=[(0, g_blade("Right")), (TK, V(-0.35, 0.85, 0.45)), (TB, V(0.55, 0.75, 0.40), "out"), (T, g_blade("Right"))])),
              "Left": dict(fn=ShieldArm(extra=[(0, V(0, 0, 0)), (TB, V(0.10, 0.0, -0.02), "out"), (T, V(0, 0, 0))]), fix_tau=0.0, fore_w=1.5)},
        damage_window=(0.10, 0.17),
    )


def spec_shield_punch():
    """Punch with the shield boss from guard: weight onto the front foot (it slides 0.15 m), the
    left shoulder drives forward, the shield goes straight out ~0.35 m with its face square to the
    front, then back to guard. ~0.70 s, boss at full reach ~0.30 s."""
    T, TP, TH, TR = 0.70, 0.30, 0.38, 0.62
    return dict(
        name="shield_punch", seconds=T, base=guard("ss"), action="shield_bash",
        classes=["sword_shield", "curved_shield", "spear_shield"], loop=False, strike="L", strike_point="shield_boss",
        hips_off=[(0, V(0, 0, 0)), (0.10, V(0, -0.02, -0.03)), (TP, V(0.0, -0.05, 0.16), "thrust"), (TH, V(0, -0.05, 0.16)),
                  (TR, V(0, -0.01, 0.02)), (T, V(0, 0, 0))],
        hips_rot=[(0, V(0, 0, 0)), (0.10, V(5, 0, 0)), (TP, V(-14, 5, 0), "thrust"), (TH, V(-12, 4, 0)), (T, V(0, 0, 0))],
        spine=[(0, V(0, 0, 0)), (0.10, V(6, 0, 0)), (TP, V(-18, 9, 0), "thrust"), (TH, V(-15, 8, 0)), (T, V(0, 0, 0))],
        head_keep=0.85,
        clav={"Left": [(0, V(0, 0, 0)), (TP, V(-14, 0, 0), "thrust"), (TH, V(-12, 0, 0)), (T, V(0, 0, 0))]},
        feet={"Left": dict(steps=[(0.04, 0.26, V(0, 0, 0.15), 0.04), (0.42, 0.64, V(0, 0, -0.15), 0.03)]),
              "Right": dict(heel=[(0, 0), (0.08, 0), (0.26, 18), (0.42, 18), (0.62, 0)])},
        arms={"Left": dict(fn=ShieldArm(extra=[(0, V(0, 0, 0)), (0.10, V(0.0, 0.0, -0.05)), (TP, V(-0.03, 0.02, 0.12), "thrust"),
                                               (TH, V(-0.03, 0.02, 0.11)), (TR, V(0, 0, 0.01)), (T, V(0, 0, 0))]), fix_tau=0.0, fore_w=2.0)},
        damage_window=(0.26, 0.34),
    )


def spec_thrust_spear_overhand():
    """Hasta held overhand above the shoulder (thumb-forward 'javelin' grip: the shaft lies along the
    fist's knuckle line, point ahead, so the guard's grip is kept and no regrip is needed), behind a
    small shield: the hand rises beside the ear with the point tipped down, then drives forward and
    down so the point lands at chest height ~2.4 m out; the front foot slides 0.15 m; back to guard."""
    T = 1.0
    TC, TE, TH, TR = 0.28, 0.48, 0.56, 0.86
    # With the shaft along the knuckle line the spear is ~perpendicular to the forearm, so the hand
    # stays ABOVE the shoulder with the forearm angled up (the hoplite overhand): the thrust is the
    # shoulder, body and a partial elbow extension driving the raised fist forward ~0.6 m.
    d_raise = V(0.04, -0.30, 1.0).normalized()      # point tipped down from the raised hand
    d_ext = V(0.03, -0.10, 1.0).normalized()        # forward and down onto the chest ~2.3 m out
    # raised: upper arm out to his right ~horizontal, forearm up (elbow ~90 deg); lock-out: the fist
    # still above the shoulder, 0.45 m ahead of it (elbow ~60 deg)
    ext = lambda comp: Wpose(comp, TE)[P + "RightArm"][1] + V(-0.04, 0.16, 0.50)
    return dict(
        name="thrust_spear_overhand", seconds=T, base=guard("ss"), action="attack_thrust_overhand",
        classes=["spear_shield"], loop=False, strike="R", tip_len=2.0, thrust=True,
        hips_off=[(0, V(0, 0, 0)), (0.16, V(0, -0.01, -0.04)), (TE, V(0.02, -0.06, 0.20), "thrust"), (0.58, V(0.02, -0.06, 0.20)),
                  (TR, V(0, -0.02, 0.03)), (T, V(0, 0, 0))],
        hips_rot=[(0, V(0, 0, 0)), (0.16, V(-10, -2, 0)), (TE, V(24, 5, 0), "thrust"), (0.58, V(20, 4, 0)), (TR, V(3, 0, 0)), (T, V(0, 0, 0))],
        spine=[(0, V(0, 0, 0)), (0.16, V(-10, -4, 0)), (TE, V(24, 10, 0), "thrust"), (0.58, V(20, 8, 0)), (TR, V(3, 1, 0)), (T, V(0, 0, 0))],
        head_keep=0.85,
        clav={"Right": [(0, V(0, 0, 0)), (TC, V(-4, 0, 10)), (TE, V(14, 0, 4), "thrust"), (0.58, V(10, 0, 3)), (TR, V(0, 0, 0)), (T, V(0, 0, 0))]},
        feet={"Left": dict(steps=[(0.10, 0.34, V(0, 0, 0.15), 0.04), (0.64, 0.88, V(0, 0, -0.15), 0.03)]),
              "Right": dict(heel=[(0, 0), (0.14, 0), (0.40, 22), (0.60, 22), (0.84, 0)])},
        arms={"Right": dict(fn=Keyed(
                  wrist=[(0, g_wrist("Right")), (TC, lambda comp: Wpose(comp, TC)[P + "RightArm"][1] + V(-0.22, 0.25, -0.08)),
                         (TE, ext, "thrust"), (TH, lambda comp: Wpose(comp, TH)[P + "RightArm"][1] + V(-0.04, 0.15, 0.52)),
                         (TR, hips_rel(TR, V(-0.34, 0.08, -0.14))), (T, g_wrist("Right"))],
                  blade=[(0, g_blade("Right")), (TC, d_raise), (TH, d_ext), (TR, V(0.05, 0.9, 0.8)), (T, g_blade("Right"))],
                  aim=(TC, TH + 0.02, lambda comp, kd: ext(comp) + d_ext * 2.0, 0.08))),
              "Left": dict(fn=ShieldArm(extra=[(0, V(0, 0, 0)), (TE, V(0.08, 0.03, 0.04), "thrust"), (TR, V(0, 0, 0))]), fix_tau=0.0, fore_w=1.5)},
        damage_window=(0.40, 0.50),
    )


class PoleArm:
    """Two hands on one shaft. The rear (right) grip point follows `rear` (a callable (comp, t, W) ->
    world point); the shaft direction follows `shaft`; the front (left) grip is the point of the shaft
    line nearest to where the left hand wants to be (left shoulder + reach), clamped to 0.25-0.80 m
    ahead of the rear grip: the shaft slides through the front hand as the rear hand drives it."""

    def __init__(self, side, rear, shaft, reach=None, smin=0.10):
        self.side, self.rear, self.shaft, self.smin = side, rear, shaft, smin
        self.reach = reach or [(0, POLE_REACH)]       # keyed over clip time

    def __call__(self, comp, t, W):
        g = self.rear(comp, t, W)
        d = self.shaft(comp, t, W).normalized()
        if self.side == "Right":
            return g, d, None, None
        want = W[P + "LeftArm"][1] + AC.track(self.reach, t)
        s = max(self.smin, min(0.85, (want - g).dot(d)))
        return g + d * s, d, None, None


POLE_D = V(0.10, 0.17, 1.0).normalized()            # trident levelled, point ~10 deg up, a touch inward
POLE_REAR = V(-0.20, 0.03, -0.03)                    # rear grip beside the right hip (hips-relative, gs guard)
POLE_REACH = V(-0.10, -0.30, 0.45)                   # where the front hand wants to be, from the left shoulder


def chest_carry(comp, t, W, v, is_dir=False):
    """a point / direction defined at frame 0 relative to Spine2, carried by the chest's idle sway."""
    R0, p0 = comp.W0[P + "Spine2"]
    R, p = W[P + "Spine2"]
    if is_dir:
        return R @ (R0.inverted() @ v)
    return p + R @ (R0.inverted() @ (v - p0))


def spec_guard_2h_polearm():
    T = 2.0                                          # gs_guard_idle's own loop (2.0 s)
    rear0 = lambda comp: comp.W0[AC.HIPS][1] + POLE_REAR
    rear = lambda comp, t, W: chest_carry(comp, t, W, rear0(comp))
    shaft = lambda comp, t, W: chest_carry(comp, t, W, POLE_D, True)
    fn, frames = GUARDS.get("gs_anim") or (None, None)
    if fn is None:
        fr = AC.sample_locals(NS["GS"], "great sword idle")
        fn = lambda t, fr=fr: ({k: v.copy() for k, v in fr[min(len(fr) - 1, int(round(t * FPS)))][0].items()},
                               fr[min(len(fr) - 1, int(round(t * FPS)))][1].copy())
        GUARDS["gs_anim"] = (fn, fr)
    return dict(
        name="guard_2h_polearm", seconds=T, base=fn, action="guard_idle", classes=["trident_net"], loop=True, strike=None,
        base_desc="great sword idle (gs_guard_idle) legs/torso, animated; arms re-posed on a levelled trident",
        arms={"Right": dict(fn=PoleArm("Right", rear, shaft), grip=True, anchor="none", smooth=2.0),
              "Left": dict(fn=PoleArm("Left", rear, shaft), grip=True, anchor="none", smooth=2.0)},
        tip_len=1.8,
    )


def spec_thrust_2h_polearm():
    T = 1.0
    TC, TE, TH, TR = 0.22, 0.44, 0.52, 0.84
    base = guard("gs")
    gp = json.loads((WORK / "guard_2h_polearm_arm_params.json").read_text())
    rear0 = lambda comp: comp.W0[AC.HIPS][1] + POLE_REAR
    ka = [(0, V(0, 0, 0)), (TC, V(0.01, 0.0, -0.18)), (TE, V(0.10, 0.0, 0.64), "thrust"), (TH, V(0.10, 0.0, 0.66)),
          (TR, V(0.02, 0.0, 0.05)), (T, V(0, 0, 0))]               # rear-hand drive on top of the body's travel
    hips = [(0, V(0, 0, 0)), (0.12, V(0, -0.02, -0.04)), (TE, V(0.0, -0.06, 0.24), "thrust"), (0.58, V(0.0, -0.06, 0.24)),
            (TR, V(0, -0.02, 0.03)), (T, V(0, 0, 0))]
    rear = lambda comp, t, W: rear0(comp) + AC.track(hips, t) + AC.track(ka, t)
    reach = [(0, POLE_REACH), (TC, POLE_REACH), (TE, V(-0.06, -0.24, 0.56), "thrust"), (TH, V(-0.06, -0.24, 0.56)), (TR, POLE_REACH), (T, POLE_REACH)]
    shaft = lambda comp, t, W: POLE_D
    return dict(
        name="thrust_2h_polearm", seconds=T, base=base, action="attack_thrust_2h", classes=["trident_net"], loop=False,
        strike="R", tip_len=1.8, thrust=True,
        base_desc="great sword idle frame 0 legs/torso (= guard_2h_polearm frame 0)",
        hips_off=hips,
        hips_rot=[(0, V(0, 0, 0)), (0.12, V(-6, 0, 0)), (TE, V(16, 4, 0), "thrust"), (0.58, V(14, 3, 0)), (TR, V(2, 0, 0)), (T, V(0, 0, 0))],
        spine=[(0, V(0, 0, 0)), (0.12, V(-6, -2, 0)), (TE, V(16, 8, 0), "thrust"), (0.58, V(14, 6, 0)), (TR, V(2, 1, 0)), (T, V(0, 0, 0))],
        head_keep=0.85,
        clav={"Right": [(0, V(0, 0, 0)), (TE, V(10, 0, 0), "thrust"), (0.58, V(8, 0, 0)), (TR, V(0, 0, 0)), (T, V(0, 0, 0))]},
        feet={"Left": dict(steps=[(0.06, 0.30, V(0, 0, 0.25), 0.05), (0.60, 0.86, V(0, 0, -0.25), 0.04)]),
              "Right": dict(heel=[(0, 0), (0.10, 0), (0.36, 22), (0.58, 22), (0.82, 0)])},
        arms={"Right": dict(fn=PoleArm("Right", rear, shaft), grip=True, anchor=(gp["Right"], gp["Right"])),
              "Left": dict(fn=PoleArm("Left", rear, shaft, reach=reach), grip=True, anchor=(gp["Left"], gp["Left"]))},
        damage_window=(0.38, 0.48),
    )


SPECS = {
    "thrust_1h_shield": spec_thrust_1h_shield,
    "parry_beat": spec_parry_beat,
    "thrust_spear_overhand": spec_thrust_spear_overhand,
    "guard_2h_polearm": spec_guard_2h_polearm,
    "thrust_2h_polearm": spec_thrust_2h_polearm,
    "shield_punch": spec_shield_punch,
    "step_left": lambda: spec_step("step_left", V(1.9, 0, 0), "Left"),
    "step_right": lambda: spec_step("step_right", V(-1.9, 0, 0), "Right"),
    "step_back": lambda: spec_step("step_back", V(0, 0, -1.6), "Right", t_lead=(0.03, 0.30), t_trail=(0.07, 0.36)),
    "step_in": lambda: spec_step("step_in", V(0, 0, 1.4), "Left", t_lead=(0.03, 0.28), t_trail=(0.09, 0.36)),
}
# the same quick-steps started and ended on the trident guard (guard_2h_polearm frame 0) and
# on the one-weapon guard (ax_guard_idle: no shield), so a cross-fade from those guards does not swap
# the arms to a shield guard for 0.6 s. Same generator, the guard's own stance.
for _b, _sfx in (("pole", "_2h"), ("ax", "_1h")):
    SPECS["step_left" + _sfx] = (lambda b=_b, s=_sfx: spec_step("step_left" + s, V(1.9, 0, 0), "Left", base=b))
    SPECS["step_right" + _sfx] = (lambda b=_b, s=_sfx: spec_step("step_right" + s, V(-1.9, 0, 0), "Right", base=b))
    SPECS["step_back" + _sfx] = (lambda b=_b, s=_sfx: spec_step("step_back" + s, V(0, 0, -1.6), "Right", t_lead=(0.03, 0.30), t_trail=(0.07, 0.36), base=b))
    SPECS["step_in" + _sfx] = (lambda b=_b, s=_sfx: spec_step("step_in" + s, V(0, 0, 1.4), "Left", t_lead=(0.03, 0.28), t_trail=(0.09, 0.36), base=b))


# ------------------------------------------------------------------ build one clip
def compose_S(comp, sp):
    frames = comp.run()
    n = comp.n
    tip_len = sp.get("tip_len", NS["BLADE"])
    tip_sign = sp.get("tip_sign", 1.0)
    extra = {"tipR": [], "tipL": [], "RF": [], "LF": [], "hipsB": [], "fwdB": None}
    # the shield boss as the bench mounts the shield: 55 % down LeftForeArm -> LeftHand, 0.075 m out
    # of the back of the forearm (rest-pose +Y carried in the forearm's frame)
    back_local = AC.GUARD_S["rest_w"][P + "LeftForeArm"][0].inverted() @ Vector((0, 1, 0))
    for W in frames:
        for side, key in (("Right", "tipR"), ("Left", "tipL")):
            # the weapon tip as the bench mounts the weapon (author_core.Limb: grip + L along the blade axis)
            Rh, h = W[P + side + "Hand"]
            extra[key].append(comp.limbs["arm" + side].tip(Rh, h, tip_len * tip_sign))
        if sp.get("strike_point") == "shield_boss":
            Rf, pf = W[P + "LeftForeArm"]
            extra["tipL"][-1] = pf.lerp(W[P + "LeftHand"][1], 0.55) + (Rf @ back_local) * 0.075
        extra["RF"].append(W[P + "RightToeBase"][1].copy())
        extra["LF"].append(W[P + "LeftToeBase"][1].copy())
        extra["hipsB"].append(W[AC.HIPS][1].copy())
    G = AC.GUARD_S
    return dict(names=AC.NAMES, parent=AC.PARENT, rest_w=G["rest_w"], frames=frames, n=n, extra=extra,
                src="authored:" + sp["name"], src_fps=FPS, src_frames=n, trim=[0.0, sp["seconds"]], toe_rest=G["toe_rest"])


def checks(comp, sp):
    """Blender-side checks on the X Bot: joint flips, start/end vs guard, damage tick geometry."""
    frames = comp.frames
    L = [AC.locals_of(W) for W in frames]
    flips = 0.0
    flip_at = None
    for k in range(1, len(L)):
        for nm in AC.NAMES:
            a = AC.qangle(L[k - 1][nm], L[k][nm])
            if a > flips:
                flips, flip_at = a, (k / FPS, nm)
    W0, We = comp.W0, comp.We
    Lg0, Lge = AC.locals_of(W0), AC.locals_of(We)
    d0, b0 = max((AC.qangle(L[0][nm], Lg0[nm]), nm) for nm in AC.NAMES)
    d1, b1 = max((AC.qangle(L[-1][nm], Lge[nm]), nm) for nm in AC.NAMES)
    # positional: max joint distance (hips-relative) first/last vs the guard
    def pdist(Wa, Wb):
        ha, hb = Wa[AC.HIPS][1], Wb[AC.HIPS][1]
        return max(((Wa[n][1] - ha) - (Wb[n][1] - hb)).length for n in AC.NAMES)
    out = {"max_bone_step_deg_per_frame": round(flips, 1), "max_step_at": [round(flip_at[0], 3), flip_at[1]] if flip_at else None,
           "first_vs_guard_max_deg": round(d0, 2), "last_vs_guard_max_deg": round(d1, 2),
           "first_vs_guard_max_joint_m": round(pdist(frames[0], W0), 4), "last_vs_guard_max_joint_m": round(pdist(frames[-1], We), 4)}
    # foot slide in the world (source frame = clip + ground travel): planted = toe within 4 cm of its rest height
    slide = {}
    for side in ("Left", "Right"):
        pts = [W[P + side + "ToeBase"][1] for W in frames]
        base = AC.GUARD_S["toe_rest"][side]
        best = 0.0
        anchor = None
        for p in pts:
            if p.y - base < 0.02:
                if anchor is None:
                    anchor = p
                best = max(best, math.hypot(p.x - anchor.x, p.z - anchor.z))
            else:
                anchor = None
        slide[side] = round(best, 4)
    out["xbot_planted_toe_slide_m"] = slide
    out["worst_bone_first_last"] = [b0, b1]
    tl, ts = sp.get("tip_len", NS["BLADE"]), sp.get("tip_sign", 1.0)
    path = []
    for k, W in enumerate(frames):
        Rh, h = W[P + "RightHand"]
        tip = comp.limbs["armRight"].tip(Rh, h, tl * ts)
        path.append([round(k / FPS, 3), [round(c, 3) for c in tip], [round(c, 3) for c in h], round(W[AC.HIPS][1].z, 3), round(W[AC.HIPS][1].y, 3)])
    out["tipR_world_hand_hipsz_hipsy"] = path
    if sp.get("arms", {}).get("Left", {}).get("grip"):
        # two hands on one shaft: distance of the left grip point from the right hand's weapon line
        lr, ll = comp.limbs["armRight"], comp.limbs["armLeft"]
        dmax = 0.0
        for W in frames:
            Rr, hr = W[P + "RightHand"]
            Rl, hl = W[P + "LeftHand"]
            o, d = lr.grip_point(Rr, hr), lr.blade_dir(Rr)
            v = ll.grip_point(Rl, hl) - o
            dmax = max(dmax, (v - d * v.dot(d)).length)
        out["xbot_left_grip_off_shaft_m"] = round(dmax, 4)
    return out


def restrike(S, rec, sp):
    """build_clips' strike_t is the fastest in-front tip moment of the WHOLE clip; on a 2 m spear the
    raise sweeps the point faster than the thrust itself, so for authored attacks the same rule
    (hips-relative tip speed, smoothed, tip >= 0.35 m ahead; wind-up / recovery at 30 % of it) is
    applied inside the designed blow (damage window +- 0.1 s). The clip-wide pick is kept as
    strike.fastest_any_t, and build_clips' strike extras (cone_t, side, ...) are re-derived."""
    st = rec["strike"]
    limb = sp["strike"]
    ex, n = S["extra"], S["n"]
    pts = {"R": ex["tipR"], "L": ex["tipL"]}[limb]
    rel = [p - h for p, h in zip(pts, ex["hipsB"])]
    spd = NS["gauss_smooth"]([0.0] + [(rel[i] - rel[i - 1]).length * FPS for i in range(1, n)], 0.7)
    a, b = sp["damage_window"]
    win = [i for i in range(n) if a - 0.1 <= i / FPS <= b + 0.1 and rel[i].z >= 0.35]
    if not win:
        return
    best = max(win, key=lambda i: spd[i])
    thr = 0.3 * spd[best]
    w = best
    while w > 0 and spd[w] > thr:
        w -= 1
    r = best
    while r < n - 1 and spd[r] > thr:
        r += 1
    st["fastest_any_t"] = st["strike_t"]
    v = rel[min(n - 1, best + 1)] - rel[max(0, best - 1)]
    v = v.normalized() if v.length > 1e-6 else v
    st.update({"strike_t": round(best / FPS, 3), "windup_end_t": round(w / FPS, 3), "recovery_start_t": round(r / FPS, 3),
               "strikes": [{"t": round(best / FPS, 3), "speed_mps": round(spd[best], 1),
                            "tip_fwd_left_up_m": [round(rel[best].z, 2), round(rel[best].x, 2), round(rel[best].y, 2)],
                            "tip_dir_fwd_left_up": [round(v.z, 2), round(v.x, 2), round(v.y, 2)]}]})
    if "strike_extras" in NS:
        rm = rec.get("root_motion") or {}
        xz = rm.get("xz_m") if rm.get("applied") else None
        dx = [p[0] for p in xz] if xz else [0.0] * n
        dz = [p[1] for p in xz] if xz else [0.0] * n
        st.update(NS["strike_extras"](S, st, limb, dx, dz, rec["weapon_classes"]))


def build_one(name):
    sp = SPECS[name]()
    comp = AC.Composer(sp)
    t0 = time.time()
    S = compose_S(comp, sp)
    NS["CLIPS"][name] = ("authored", name, sp["action"], sp["classes"],
                         dict(loop=sp.get("loop", False), strike=sp.get("strike")))
    real_sample = NS["sample"]
    NS["sample"] = lambda *a, **k: S
    try:
        rec = NS["build"](name)
    finally:
        NS["sample"] = real_sample
    rep = {"compose": comp.report, "checks": checks(comp, sp), "seconds_cpu": round(time.time() - t0, 1)}
    # the arm parameters of the first frame: a clip that must START on this clip's first pose (the
    # polearm thrust on guard_2h_polearm) anchors to them
    (WORK / f"{name}_arm_params.json").write_text(json.dumps({s: list(p[0]) for s, p in comp.arm_params.items()}))
    rec["authored"] = True
    rec["source"] = {"authored_by": "tools/cast/author_clips2.py", "base": sp.get("base_desc", "guard idle frame 0"),
                     "method": "guard pose + eased torso deltas + two-bone IK legs/arms on the X Bot, 30 fps bake"}
    if sp.get("damage_window") and rec.get("strike"):
        restrike(S, rec, sp)
        if rec["strike"].get("in_front"):
            rec.pop("rejected", None)
        rec["strike"]["design_damage_window_s"] = list(sp["damage_window"])
        # contact = first moment the tip (hips-relative, as strike_info measures reach) is at
        # >= 97 % of its full forward reach: where a thrust lands. strike_t stays the shared
        # "fastest tip" definition of build_clips.py.
        ex = S["extra"]
        key = "tipR" if sp.get("strike") == "R" else "tipL"
        rel = [p - h for p, h in zip(ex[key], ex["hipsB"])]
        mx = max(r.z for r in rel)
        k = next(i for i, r in enumerate(rel) if r.z >= 0.97 * mx)
        rec["strike"]["contact_t"] = round(k / FPS, 3)
        rec["strike"]["contact_tip_fwd_left_up_m"] = [round(rel[k].z, 2), round(rel[k].x, 2), round(rel[k].y, 2)]
        st = rec["strike"]
        if sp.get("thrust") and st.get("cone_bearing_deg") is not None and abs(st["cone_bearing_deg"]) <= 10 and not st.get("in_front"):
            # build_clips' in_front rule (>= 50 % of the peak tip speed at the most-ahead frame) is
            # a slash rule: a thrust's most-ahead frame IS its lock-out, where the tip stops.
            st["in_front"] = True
            st["in_front_rule"] = ("thrust: tip %.1f deg from dead ahead at the lock-out (cone_t); the slash rule "
                                   "(>= 50%% of peak tip speed there) does not apply to a thrust" % st["cone_bearing_deg"])
            rec.pop("rejected", None)
    if sp.get("tip_len") and rec.get("strike"):
        rec["strike"]["tip_len_m"] = sp["tip_len"]
        rec["strike"]["tip_along"] = "index->pinky (reverse grip)" if sp.get("tip_sign", 1) < 0 else "pinky->index"
    (WORK / f"{name}_report.json").write_text(json.dumps(rep, indent=1))
    log(name, json.dumps(rep))
    return rec


# ------------------------------------------------------------------ manifest merge (additive)
def merge(recs):
    auth = json.loads(AUTH_JSON.read_text()) if AUTH_JSON.exists() else {"about": "", "clips": {}}
    auth["about"] = ("Authored clips (tools/cast/author_clips2.py). Same record format as manifest.json clips; "
                     "merged into manifest.json by that script (--merge-only re-merges after a build_clips.py run).")
    auth["clips"].update(recs)
    # The weapon frame these clips were authored in, as a LOCAL transform under each hand bone
    # (glTF / three.js bone-local, X Bot metres): grip origin, +Y = blade / shaft, +X = toward the
    # fingertips. Clip rotations are absolute on every bone, so the hand's WORLD rotation is the
    # same on every body: a weapon mounted with this frame points where the clip designed it on
    # all eleven bodies (scale the position by body hips / hips_ref_height_m). Two-handed weapons
    # need it: the per-body knuckle rule (viewer.js attachRule) is 15-21 deg off it on real bodies.
    mounts = {}
    for side in ("Right", "Left"):
        lb = AC.Limb(side, "arm", AC.fk(*guard("ss")(0.0)))
        x, y = lb.a_local, lb.k_local
        q = AC.frame_from(x, y)
        mounts[side + "Hand"] = {"pos": [round(c, 5) for c in lb.m_local], "quat_xyzw": [round(c, 6) for c in (q.x, q.y, q.z, q.w)]}
    auth["xbot_weapon_mount"] = {"about": "bone-local weapon frame under mixamorig{Right,Left}Hand the authored clips were designed in "
                                 "(grip origin, +Y blade/shaft, +X toward the fingertips); position in X Bot metres (scale by hips_height_m / hips_ref_height_m)",
                                 **mounts}
    AUTH_JSON.write_text(json.dumps(auth, indent=1))
    man_p = CLIPDIR / "manifest.json"
    man = json.loads(man_p.read_text())
    for nm, r in auth["clips"].items():
        man["clips"][nm] = r
    by = {}
    for nm, r in man["clips"].items():
        if r.get("rejected"):            # same rule as build_clips.write_manifest
            continue
        for cl in r["weapon_classes"]:
            lst = by.setdefault(cl, {}).setdefault(r["action"], [])
            if nm not in lst:
                lst.append(nm)
    man["by_class"] = by
    man["total_kb"] = round(sum(r["kb"] for r in man["clips"].values()), 1)
    tmp = man_p.with_suffix(".tmp")
    tmp.write_text(json.dumps(man, indent=1))
    tmp.replace(man_p)
    log("manifest:", len(man["clips"]), "clips,", man["total_kb"], "KB; authored:", sorted(auth["clips"]))


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    rp = WORK / "ranges.json"
    if "--ranges" in args or not rp.exists():
        AC.set_ranges(measure_ranges())
    else:
        AC.set_ranges(json.loads(rp.read_text()))
    if "--merge-only" in args:
        merge({})
        return
    names = [a for a in args if not a.startswith("--")] or list(SPECS)
    recs = {}
    for nm in names:
        recs[nm] = build_one(nm)
    merge(recs)
    print("AUTHOR_DONE", flush=True)


main()
