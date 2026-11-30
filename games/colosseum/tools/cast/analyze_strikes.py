"""Classify attack clips by the measured path of the weapon, not by file name.

  blender --background --python tools/cast/analyze_strikes.py -- [--pack <pack>] [name-substring ...]

For each clip: sample at the source rate, build the blade tip of each fist
(grip = mid(Hand, Middle1); axis = Pinky1 -> Index1 knuckle line; tip = grip + 0.8 m * axis),
express it in the character's own frame at frame 0 (fwd = facing, right, up),
find the speed peaks of each tip and of each foot, and report for every peak:
time, speed, velocity direction (fwd/right/up components), tip position (fwd, right, up)
relative to the hips. Writes tools/cast/_work/strikes.json (merged across runs).
"""
import bpy, sys, os, json, math, glob
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = r"F:\games\forgeflow-games-assets\_downloaded\mixamo\animations"
OUT = os.path.join(HERE, "_work", "strikes.json")
P = "mixamorig:"
BLADE = 0.8


def tip(arm, side):
    mw, pb = arm.matrix_world, arm.pose.bones
    h = mw @ pb[P + side + "Hand"].head
    i1 = mw @ pb[P + side + "HandIndex1"].head
    p1 = mw @ pb[P + side + "HandPinky1"].head
    m1 = mw @ pb[P + side + "HandMiddle1"].head
    axis = (i1 - p1).normalized()
    return (h + m1) * 0.5 + axis * BLADE


def peaks(series, fps, frac=0.6, gap=0.25):
    """local maxima of a speed series above frac*max, at least `gap` s apart"""
    mx = max(series) if series else 0
    out = []
    for i in range(1, len(series) - 1):
        if series[i] >= frac * mx and series[i] >= series[i - 1] and series[i] >= series[i + 1]:
            if out and (i - out[-1]) / fps < gap:
                if series[i] > series[out[-1]]:
                    out[-1] = i
                continue
            out.append(i)
    return out


def analyze(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    sc = bpy.context.scene
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    act = arm.animation_data.action
    f0, f1 = [int(round(x)) for x in act.frame_range]
    fps = sc.render.fps / sc.render.fps_base
    mw, pb = arm.matrix_world, arm.pose.bones
    sc.frame_set(f0)
    # character frame from frame 0: facing = -Y rotated by hips yaw; use the
    # vector between the up-legs to get "right"
    lu = mw @ pb[P + "LeftUpLeg"].head
    ru = mw @ pb[P + "RightUpLeg"].head
    right = Vector((ru.x - lu.x, ru.y - lu.y, 0)).normalized()
    up = Vector((0, 0, 1))
    fwd = up.cross(right).normalized()   # right x up = back, so up x right = fwd

    def loc(v, hips):
        d = v - hips
        return [round(d.dot(fwd), 3), round(d.dot(right), 3), round(d.dot(up), 3)]

    rows = {"R": [], "L": [], "RF": [], "LF": []}
    hips_l = []
    for f in range(f0, f1 + 1):
        sc.frame_set(f)
        hips = mw @ pb[P + "Hips"].head
        hips_l.append(hips.copy())
        rows["R"].append(tip(arm, "Right"))
        rows["L"].append(tip(arm, "Left"))
        rows["RF"].append(mw @ pb[P + "RightToeBase"].head)
        rows["LF"].append(mw @ pb[P + "LeftToeBase"].head)
    res = {"file": path, "fps": fps, "frames": f1 - f0 + 1, "frame": {"fwd": list(fwd), "right": list(right)}}
    for k, pts in rows.items():
        sp = [0.0]
        for i in range(1, len(pts)):
            d = (pts[i] - hips_l[i]) - (pts[i - 1] - hips_l[i - 1])
            sp.append(d.length * fps)
        pk = peaks(sp, fps)
        ev = []
        for i in pk:
            j0, j1 = max(0, i - 1), min(len(pts) - 1, i + 1)
            vel = ((pts[j1] - hips_l[j1]) - (pts[j0] - hips_l[j0])) * (fps / max(1, j1 - j0))
            n = vel.length or 1
            ev.append({"t": round(i / fps, 3), "speed": round(sp[i], 2),
                       "dir_fwd_right_up": [round(vel.dot(fwd) / n, 2), round(vel.dot(right) / n, 2), round(vel.dot(up) / n, 2)],
                       "pos_fwd_right_up": loc(pts[i], hips_l[i])})
        # reach: max forward distance of the tip ahead of the hips
        reach = max(((p - h).dot(fwd), i) for i, (p, h) in enumerate(zip(pts, hips_l)))
        res[k] = {"peak_speed": round(max(sp), 2), "events": ev,
                  "max_fwd_reach": round(reach[0], 3), "max_fwd_reach_t": round(reach[1] / fps, 3),
                  "speed_10hz": [round(x, 1) for x in sp[::max(1, int(fps // 10))]]}
    return res


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    packs = ["Sword_and_Shield_Pack", "Great_Sword_Pack", "Pro_Melee_Axe_Pack"]
    if "--pack" in argv:
        packs = [argv[argv.index("--pack") + 1]]
    subs = [a for a in argv if not a.startswith("--") and a not in packs]
    data = json.load(open(OUT)) if os.path.exists(OUT) else {}
    for pack in packs:
        for p in sorted(glob.glob(os.path.join(ROOT, pack, "*.fbx"))):
            name = os.path.splitext(os.path.basename(p))[0]
            if name == "X Bot":
                continue
            if subs and not any(s in name for s in subs):
                continue
            key = pack + "/" + name
            data[key] = analyze(p)
            r = data[key]["R"]
            print("STRIKE", key, "Rpeak", r["peak_speed"], [(e["t"], e["speed"], e["dir_fwd_right_up"]) for e in r["events"]])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(data, open(OUT, "w"), indent=1)


main()
