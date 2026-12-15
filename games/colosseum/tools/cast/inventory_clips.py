"""Inventory every Mixamo animation FBX in the seven combat/locomotion packs.

Run (Blender 5.1, headless):
  blender --background --python tools/cast/inventory_clips.py -- [--force] [--only <substring>]

Writes:
  tools/cast/_work/inventory/<pack>__<name>.json   one record per FBX (cache; resumable)
  tools/cast/clip_inventory.json                   all records + duplicate-pack report

Every number is measured from the evaluated pose (scene.frame_set, world space,
metres, Blender Z-up, i.e. "ground plane" = XY and "height" = Z). Nothing is read
from the file name except the name itself.
"""
import bpy, sys, os, json, math, hashlib, glob
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, "_work", "inventory")
OUT = os.path.join(HERE, "clip_inventory.json")
ROOT = r"F:\games\forgeflow-games-assets\_downloaded\mixamo\animations"
PACKS = ["Sword_and_Shield_Pack", "Pro_Sword_and_Shield_Pack", "Great_Sword_Pack",
         "Pro_Melee_Axe_Pack", "Male_Injured_Pack", "Male_Locomotion_Pack", "Action_Adventure_Pack"]

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
FORCE = "--force" in argv
ONLY = argv[argv.index("--only") + 1] if "--only" in argv else None
os.makedirs(WORK, exist_ok=True)

P = "mixamorig:"
LOOP_BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
              "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
              "RightShoulder", "RightArm", "RightForeArm", "RightHand",
              "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"]


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def measure(path, pack):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path)
    sc = bpy.context.scene
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm is None or not arm.animation_data or not arm.animation_data.action:
        return {"pack": pack, "name": os.path.splitext(os.path.basename(path))[0], "error": "no armature action"}
    act = arm.animation_data.action
    f0, f1 = int(round(act.frame_range[0])), int(round(act.frame_range[1]))
    fps = sc.render.fps / sc.render.fps_base
    pb = arm.pose.bones
    mw = arm.matrix_world

    def wpos(name):
        return mw @ pb[P + name].head

    frames = list(range(f0, f1 + 1))
    hips, rh, lh, foot_low, quats = [], [], [], [], []
    # rest heights of the foot joints, so "lowest foot" is the sole, not the ankle
    rest = {n: (mw @ arm.data.bones[P + n].head_local).z for n in
            ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase", "LeftToe_End", "RightToe_End")}
    for f in frames:
        sc.frame_set(f)
        hips.append(wpos("Hips").copy())
        rh.append(wpos("RightHand").copy())
        lh.append(wpos("LeftHand").copy())
        lows = [wpos(n).z - rest[n] for n in rest]   # 0 == that joint at its standing height
        foot_low.append(min(lows))
        # pose-space rotation per bone, for the loop / content-hash test
        quats.append({n: pb[P + n].matrix.to_quaternion() for n in LOOP_BONES})

    def ground(v):
        return Vector((v.x, v.y))

    travel = ground(hips[-1]) - ground(hips[0])
    peak = max((ground(h) - ground(hips[0])).length for h in hips)
    # peak hand speed, measured RELATIVE TO THE HIPS so a run does not read as a swing
    def peak_speed(hand):
        best, at = 0.0, 0.0
        for i in range(1, len(frames)):
            d = (hand[i] - hips[i]) - (hand[i - 1] - hips[i - 1])
            s = d.length * fps
            if s > best:
                best, at = s, (i) / fps
        return round(best, 2), round(at, 3)

    rh_s, rh_t = peak_speed(rh)
    lh_s, lh_t = peak_speed(lh)
    # loop test: first vs last pose
    ang = max(math.degrees(quats[0][n].rotation_difference(quats[-1][n]).angle) for n in LOOP_BONES)
    ang = min(ang, 360 - ang) if ang > 180 else ang
    dz = abs(hips[0].z - hips[-1].z)
    loops = ang < 10.0 and dz < 0.04
    # content fingerprint: rounded pose quats at 5 frames (duplicate detection across packs)
    fp = hashlib.md5()
    for i in (0, len(frames) // 4, len(frames) // 2, 3 * len(frames) // 4, len(frames) - 1):
        for n in LOOP_BONES:
            q = quats[i][n]
            fp.update(("%.3f,%.3f,%.3f,%.3f;" % (q.w, q.x, q.y, q.z)).encode())
    step = max(1, int(round(fps / 10)))
    return {
        "pack": pack,
        "name": os.path.splitext(os.path.basename(path))[0],
        "file": path,
        "md5": md5(path),
        "content_hash": fp.hexdigest(),
        "frames": len(frames),
        "frame_range": [f0, f1],
        "fps": fps,
        "seconds": round((f1 - f0) / fps, 3),
        "loops": loops,
        "loop_pose_delta_deg": round(ang, 1),
        "loop_hips_dz_m": round(dz, 3),
        "hips_height_start_m": round(hips[0].z, 3),
        "hips_height_min_m": round(min(h.z for h in hips), 3),
        "hips_travel_xy_m": [round(travel.x, 3), round(travel.y, 3)],
        "hips_travel_m": round(travel.length, 3),
        "hips_peak_offset_m": round(peak, 3),
        "in_place": travel.length < 0.12 and peak < 0.2,
        "rhand_peak_speed_mps": rh_s, "rhand_peak_t": rh_t,
        "lhand_peak_speed_mps": lh_s, "lhand_peak_t": lh_t,
        "foot_low_min_m": round(min(foot_low), 3),
        "foot_low_max_m": round(max(foot_low), 3),
        "foot_low_10hz": [round(x, 3) for x in foot_low[::step]],
    }


def main():
    files = []
    for pack in PACKS:
        for p in sorted(glob.glob(os.path.join(ROOT, pack, "*.fbx"))):
            if os.path.basename(p).lower() == "x bot.fbx":
                continue
            files.append((pack, p))
    for pack, p in files:
        name = os.path.splitext(os.path.basename(p))[0]
        if ONLY and ONLY not in name:
            continue
        cache = os.path.join(WORK, "%s__%s.json" % (pack, name.replace(" ", "_")))
        if os.path.exists(cache) and not FORCE:
            continue
        try:
            rec = measure(p, pack)
        except Exception as e:  # report, never hide
            rec = {"pack": pack, "name": name, "file": p, "error": repr(e)}
        with open(cache, "w") as f:
            json.dump(rec, f, indent=1)
        print("INV", pack, name, rec.get("seconds"), rec.get("loops"), rec.get("hips_travel_m"), rec.get("error", ""))

    recs = []
    for c in sorted(glob.glob(os.path.join(WORK, "*.json"))):
        with open(c) as f:
            recs.append(json.load(f))
    # duplicate packs: compare by md5 and by pose content, per name
    by = {}
    for r in recs:
        by.setdefault(r["pack"], {})[r["name"]] = r
    dups = []
    packs = sorted(by)
    for i, a in enumerate(packs):
        for b in packs[i + 1:]:
            common = sorted(set(by[a]) & set(by[b]))
            if not common:
                continue
            same_bytes = sum(1 for n in common if by[a][n].get("md5") == by[b][n].get("md5"))
            same_pose = sum(1 for n in common if by[a][n].get("content_hash") == by[b][n].get("content_hash"))
            dups.append({"a": a, "b": b, "common_names": len(common), "byte_identical": same_bytes,
                         "pose_identical": same_pose,
                         "only_in_a": sorted(set(by[a]) - set(by[b])),
                         "only_in_b": sorted(set(by[b]) - set(by[a]))})
    # also: identical content anywhere (same clip under two names)
    seen = {}
    for r in recs:
        if "content_hash" in r:
            seen.setdefault(r["content_hash"], []).append("%s/%s" % (r["pack"], r["name"]))
    same_content = [v for v in seen.values() if len(v) > 1]
    out = {"root": ROOT, "packs": PACKS, "count": len(recs), "pack_overlap": dups,
           "identical_content_groups": same_content, "clips": recs}
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
    print("WROTE", OUT, len(recs), "records")


main()
