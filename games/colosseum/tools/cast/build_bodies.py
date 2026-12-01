"""Build game-ready skinned gladiator bodies: assets/cast/<slug>/body.glb.

Run (Blender 5.1, headless; one process does every requested slug):

    "C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe" --background ^
        --python tools/cast/build_bodies.py -- [slug ...] [--force]

No slugs = all eleven. A slug is skipped when its body.glb is newer than its
inputs, this script, and cast_common.py (idempotent / resumable); --force rebuilds.

Per slug:
  1. import tools/mixamo_rigged/<slug>/<slug>.fbx (Mixamo auto-rig: mesh + weights)
  2. take the material + textures from tools/mixamo_meshes/<slug>.glb. The two
     meshes were verified IDENTICAL per vertex and per loop (same vertex order,
     max UV difference 0.0) -- the script re-checks that and refuses to build on
     a mismatch instead of silently transferring.
  3. bake every object transform into the data: the armature object and the
     mesh object end with identity matrices; soles on z=0; origin under the
     hips; facing -Y in Blender == +Z in glTF (the game's forward).
  4. scale uniformly to the stature in cast_common.STATURE.
  5. weights: drop < 1 % influences, limit to 4, normalise; every vertex weighted.
  6. per-body weight repairs (REPAIRS below), each one judged by a QC render.
  7. one material, base colour (+ normal) at TEX_SIZE as WebP; Draco geometry.
     (DYE: a masked hue / saturation correction of a garment, decided per texel by
     where on the body it paints -- the thraex's lime skirt -> dyed dark green wool,
     green specks refilled; picture of the decision in _work/<slug>_dye_mask.png.)
  8. export GLB; write assets/cast/bodies.json (heights, hips height, bones...).
"""
import bpy, sys, os, json, math, time
from pathlib import Path
from mathutils import Matrix, Vector
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cast_common as C  # noqa: E402

LOG = []


def log(*a):
    s = " ".join(str(x) for x in a)
    print("[build]", s, flush=True)
    LOG.append(s)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------------------
# X Bot reference (Head-joint height / crown height), cached
# ---------------------------------------------------------------------------

def xbot_reference():
    cache = C.WORK / "xbot_ref.json"
    if cache.exists():
        ref = json.loads(cache.read_text())
        if "hand_z" in ref:                     # older caches lack the hand roll reference
            return ref
    reset()
    bpy.ops.import_scene.fbx(filepath=str(C.XBOT_FBX))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    surf = next(o for o in bpy.data.objects if o.type == "MESH" and "Surface" in o.name)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = surf.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.array([(ev.matrix_world @ v.co)[:] for v in me.vertices])
    ev.to_mesh_clear()
    floor, top = float(co[:, 2].min()), float(co[:, 2].max())
    head = (arm.matrix_world @ arm.data.bones["mixamorig:Head"].head_local).z
    hips = (arm.matrix_world @ arm.data.bones["mixamorig:Hips"].head_local).z
    R = arm.matrix_world.to_3x3().normalized()
    hand_z = {s: list((R @ arm.data.bones[f"mixamorig:{s}Hand"].matrix_local.to_3x3() @ Vector((0, 0, 1))).normalized())
              for s in ("Left", "Right")}
    ref = {"floor": floor, "crown": top, "head_joint": head, "hips": hips,
           "head_ratio": (head - floor) / (top - floor), "height": top - floor, "hand_z": hand_z}
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(ref, indent=1))
    return ref


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def mesh_co(obj):
    me = obj.data
    a = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def loop_uv(obj):
    me = obj.data
    a = np.zeros(len(me.loops) * 2)
    me.uv_layers[0].data.foreach_get("uv", a)
    return a.reshape(-1, 2)


def loop_vidx(obj):
    me = obj.data
    a = np.zeros(len(me.loops), dtype=np.int64)
    me.loops.foreach_get("vertex_index", a)
    return a


def set_active(obj):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def weight_table(obj):
    """(vertex -> list[(group_name, weight)]) as python lists."""
    names = {vg.index: vg.name for vg in obj.vertex_groups}
    return [[(names[g.group], g.weight) for g in v.groups] for v in obj.data.vertices]


def weight_stats(obj):
    infl = np.array([len(v.groups) for v in obj.data.vertices])
    sums = np.array([sum(g.weight for g in v.groups) for v in obj.data.vertices])
    return {"max_influences": int(infl.max()), "unweighted": int((infl == 0).sum()),
            "over4": int((infl > 4).sum()), "sum_min": float(sums.min()), "sum_max": float(sums.max())}


def bake_world(arm, mesh, M):
    """Apply world matrix M (on top of current world matrices) into data;
    leave both objects with identity transforms."""
    mesh.data.transform(M @ mesh.matrix_world)
    Ma = M @ arm.matrix_world
    set_active(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    # NOT EditBone.transform(): in Blender 5.1 it produced a 180-degree X flip
    # for the Mixamo armature's X+90 object matrix (measured: a toe at world
    # y=-0.105,z=-0.936 came out at y=+0.936,z=-0.105). Head/tail/roll by hand.
    # Snapshot first: a connected child's head IS its parent's tail, so
    # transforming in place would move shared points twice.
    R = Ma.to_3x3().normalized()
    snap = [(eb, Ma @ eb.head, Ma @ eb.tail, (R @ eb.z_axis).normalized()) for eb in arm.data.edit_bones]
    for eb, h, t, z in snap:
        eb.head, eb.tail = h, t
    for eb, h, t, z in snap:
        eb.align_roll(z)
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.matrix_world = Matrix.Identity(4)
    mesh.matrix_parent_inverse = Matrix.Identity(4)
    mesh.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


def fix_hand_roll(arm, ref):
    """Re-roll RightHand / LeftHand to the X Bot's hand roll on rigs WITHOUT a pinky chain.

    Measured by tools/cast/viewer.html (lane "prove", tools/cast/probes/hand_twist.js + palm_roll.js): on the six
    41-bone rigs Mixamo rolled the hand bone 25-41 deg about its own axis relative to the X Bot
    (65-bone rigs 2-14 deg, which their own knuckle joints confirm), while the mesh palms are flat
    within ~10 deg. Clips copy X Bot LOCAL rotations, so the rolled bind frame turned every fist
    ~30 deg off the animation (blade tips 0.3 m low at the strike). Rolling the bone only changes
    its rest frame (bind matrix); the mesh and weights do not move. Rigs with a pinky chain keep
    their own roll: there the knuckle joints show the frame follows the modelled hand."""
    out = {}
    if "mixamorig:RightHandPinky1" in arm.data.bones:
        return out
    set_active(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    for side in ("Right", "Left"):
        eb = arm.data.edit_bones[f"mixamorig:{side}Hand"]
        before = eb.z_axis.copy()
        eb.align_roll(Vector(ref["hand_z"][side]))
        out[side] = round(math.degrees(before.angle(eb.z_axis)), 1)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    log(f"  hand roll set to the X Bot's (reduced-finger rig): changed {out} deg")
    return out


# ---------------------------------------------------------------------------
# per-body weight repairs (filled in from QC findings; each is data, not GUI)
# ---------------------------------------------------------------------------
# These meshes are split at every UV seam (~10k real points become ~21k
# vertices, 2,600-3,400 UV islands). Weights already agree across the seams
# (measured: max L1 difference 0.06), so the shipped mesh does not crack. But
# any repair that walks mesh EDGES must walk the WELDED topology, or it treats
# every UV island separately and shreds the cloth -- measured on murmillo: an
# edge-only pelvis smoothing tore the pteruges into strips. Rejected; see README.
#
# A repair is ("name", {...}) with "kind":
#   "cape": vertices behind the body (y > y0, fading in over `fade` m) between
#           z_lo and z_hi (fractions of hips height) stop following the LEGS:
#           UpLeg/Leg/Foot/Toe weight is moved to Hips, except a `keep`
#           fraction at the hem that ramps in below the hips; then the zone is
#           smoothed over welded topology so no seam opens.
REPAIRS = {}
# TRIED AND NOT SHIPPED (kept so the result is reproducible: put it in REPAIRS):
# the minotaur's fur mantle shreds in every pose. Moving its leg weight to the
# hips + welded smoothing cut edges stretched >1.5x by only 7-12 % (guard
# 3576->3309, slash 3925->3439, death 3491->3358) and showed no visible
# difference in back-view renders: the strain lives in the shoulder/neck fur
# (Hips/Spine2/Shoulder-dominant shards), not in the leg weights.
REJECTED_REPAIRS = {
    "minotaur": [("cape", {"kind": "cape", "y0": 0.25, "fade": 0.07, "z": (0.25, 1.45),
                           "keep": 0.25, "factor": 0.5, "iters": 10})],
}
EXTRA_REPAIRS = []
TWIN = False


def read_weights(mesh):
    me = mesh.data
    W = np.zeros((len(me.vertices), len(mesh.vertex_groups)), dtype=np.float64)
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    return W


def write_weights(mesh, W, rows):
    for gi, grp in enumerate(mesh.vertex_groups):
        col = W[rows, gi]
        keep = col > 1e-4
        for vi, w in zip(rows[keep].tolist(), col[keep].tolist()):
            grp.add([vi], w, "REPLACE")
        if (~keep).any():
            grp.remove(rows[~keep].tolist())


def welded_edges(mesh, tol=1e-5):
    """Edges between WELDED points (UV-seam duplicates merged), as vertex-index
    pairs of the representative vertex, plus the vertex -> point map."""
    me = mesh.data
    V = len(me.vertices)
    co = np.zeros(V * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    _, pt = np.unique(np.round(co / tol).astype(np.int64), axis=0, return_inverse=True)
    pt = pt.ravel()
    e = np.zeros(len(me.edges) * 2, dtype=np.int64); me.edges.foreach_get("vertices", e)
    pe = np.unique(np.sort(pt[e.reshape(-1, 2)], axis=1), axis=0)
    pe = pe[pe[:, 0] != pe[:, 1]]
    return pt, pe, co


def smooth_welded(W, pt, pe, f, iters):
    """Laplacian-smooth weight rows over welded topology; f = per-vertex factor."""
    P = pt.max() + 1
    cnt = np.bincount(pt, minlength=P).astype(np.float64)
    fp = np.zeros(P); np.maximum.at(fp, pt, f)
    deg = np.bincount(pe.ravel(), minlength=P).astype(np.float64)
    Wp = np.zeros((P, W.shape[1])); np.add.at(Wp, pt, W); Wp /= cnt[:, None]
    for _ in range(iters):
        acc = np.zeros_like(Wp)
        np.add.at(acc, pe[:, 0], Wp[pe[:, 1]])
        np.add.at(acc, pe[:, 1], Wp[pe[:, 0]])
        Wp += (acc / np.maximum(deg, 1)[:, None] - Wp) * fp[:, None]
    return Wp[pt]


def repair_cape(mesh, z, hips_h):
    W = read_weights(mesh)
    names = [g.name.split(":")[-1] for g in mesh.vertex_groups]
    pt, pe, co = welded_edges(mesh)
    y, h = co[:, 1], co[:, 2]
    t = np.clip((y - (z["y0"] - z["fade"])) / z["fade"], 0, 1)
    t = t * t * (3 - 2 * t)
    t *= (h > z["z"][0] * hips_h) & (h < z["z"][1] * hips_h)
    rows = np.where(t > 0)[0]
    leg = [i for i, n in enumerate(names) if any(k in n for k in ("UpLeg", "Leg", "Foot", "Toe"))]
    hip = names.index("Hips")
    # how much leg influence a hem vertex may keep: 0 at hips height, `keep` at z_lo
    keep = z["keep"] * np.clip((hips_h - h) / max(hips_h - z["z"][0] * hips_h, 1e-6), 0, 1)
    moved = W[:, leg].sum(1) * (1 - keep) * t
    scale = np.where(W[:, leg].sum(1) > 0, 1 - (1 - keep) * t, 1.0)
    W[:, leg] *= scale[:, None]
    W[:, hip] += moved
    W2 = smooth_welded(W, pt, pe, z["factor"] * t, z["iters"])
    W = np.where(t[:, None] > 0, W2, W)
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    write_weights(mesh, W, rows)
    return len(rows), float(moved.sum())


def run_repairs(slug, mesh, hips_h, extra=()):
    if os.environ.get("CAST_NO_REPAIR"):          # A/B switch for QC comparisons only
        log("  repairs SKIPPED (CAST_NO_REPAIR set)")
        return
    for name, z in list(REPAIRS.get(slug, [])) + list(extra):
        if z["kind"] == "cape":
            n, moved = repair_cape(mesh, z, hips_h)
            log(f"  repair {name}: {n} verts re-weighted (leg->hips {moved:.0f} weight-units), "
                f"welded smoothing {z['factor']} x{z['iters']}")
        else:
            raise ValueError(z["kind"])


# ---------------------------------------------------------------------------
# texture gutters
# ---------------------------------------------------------------------------
# Halving a baked atlas averages every border texel with whatever sits in the
# gutter next to it -- background, or a neighbouring island of a different
# colour. Measured on thraex: green specks from the skirt island on the thumb
# doubled in size at 1024. So before downscaling, every texel outside the UV
# islands is filled from its nearest island texels (iterative dilation).

def uv_coverage(mesh, w, h):
    me = mesh.data
    me.calc_loop_triangles()
    uv = np.zeros(len(me.loops) * 2)
    me.uv_layers[0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) * np.array([w, h])
    tl = np.zeros(len(me.loop_triangles) * 3, dtype=np.int64)
    me.loop_triangles.foreach_get("loops", tl)
    tri = uv[tl.reshape(-1, 3)]                       # (T,3,2) in pixels
    mask = np.zeros((h, w), dtype=bool)
    for a, b, c in tri:
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, w - 1), min(y1, h - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l3 = 1 - l1 - l2
        e = -0.75 / max(abs(d) ** 0.5, 1.0)           # ~half a texel of conservative slack
        inside = (l1 >= e) & (l2 >= e) & (l3 >= e)
        mask[y0:y1 + 1, x0:x1 + 1] |= inside
    return mask


def texel_surface(mesh, w, h):
    """Per texel: the bind-pose height (m, soles at 0) and |x| (m from the
    body's mid-plane) of the surface point it paints, interpolated across each
    UV triangle. NaN off the islands. (Same raster as uv_coverage.)"""
    me = mesh.data
    me.calc_loop_triangles()
    uv = np.zeros(len(me.loops) * 2)
    me.uv_layers[0].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) * np.array([w, h])
    lv = loop_vidx(mesh)
    co = mesh_co(mesh)
    tl = np.zeros(len(me.loop_triangles) * 3, dtype=np.int64)
    me.loop_triangles.foreach_get("loops", tl)
    tl = tl.reshape(-1, 3)
    hz = np.full((h, w), np.nan, dtype=np.float32)
    ax = np.full((h, w), np.nan, dtype=np.float32)
    for lo3 in tl:
        a, b, c = uv[lo3]
        P = co[lv[lo3]]                                   # (3,3) world, z up
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, w - 1), min(y1, h - 1)
        if x1 < x0 or y1 < y0:
            continue
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l3 = 1 - l1 - l2
        e = -0.75 / max(abs(d) ** 0.5, 1.0)
        inside = (l1 >= e) & (l2 >= e) & (l3 >= e)
        if not inside.any():
            continue
        zz = l1 * P[0, 2] + l2 * P[1, 2] + l3 * P[2, 2]
        xx = np.abs(l1 * P[0, 0] + l2 * P[1, 0] + l3 * P[2, 0])
        hz[y0:y1 + 1, x0:x1 + 1][inside] = zz[inside]
        ax[y0:y1 + 1, x0:x1 + 1][inside] = xx[inside]
    return hz, ax


# GARMENT DYE (owner, 2026-11-30: "the thraex skirt is neon lime"). The source
# bake painted the thraex's skirt a saturated lime and sprayed the same green
# into the seams and onto the chest / arm islands. A masked hue / saturation
# correction on the base colour, decided per texel by WHERE ON THE BODY the
# texel paints (bind pose), not by where it sits in the atlas:
#   - green texels in the skirt band (hips +- the band below) become a dyed dark
#     green wool, keeping the source's own light / dark (the folds);
#   - green texels anywhere else (chest, arms, head, shins, seams) are specks:
#     they are refilled from the surrounding non-green paint.
# hue in degrees, band = (low, high) as fractions of the hips height, x_max = m
# from the mid-plane (the arms stand out sideways in the bind pose).
DYE = {
    "thraex": {"hue": (70.0, 175.0), "sat_min": 0.28, "val_min": 0.10,
               "band": (0.50, 1.14), "x_max": 0.36,
               "wool_srgb": (0.205, 0.285, 0.165), "fold": (0.42, 1.5)},
}


def dye_garment(slug, mesh, img, hips_h, coverage):
    spec = DYE.get(slug)
    if not spec:
        return None
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    rgb = px[..., :3]
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    hue = np.degrees(np.arctan2(np.sqrt(3.0) * (g - b), 2 * r - g - b)) % 360.0
    green = (hue >= spec["hue"][0]) & (hue <= spec["hue"][1]) & (sat >= spec["sat_min"]) & (mx >= spec["val_min"])
    hz, ax = texel_surface(mesh, w, h)
    lo, hi = spec["band"][0] * hips_h, spec["band"][1] * hips_h
    on = ~np.isnan(hz)
    garment = green & on & (hz >= lo) & (hz <= hi) & (ax <= spec["x_max"])
    speck = green & ~garment
    # wool: the source's own shading (folds) carried over, relative to the
    # garment's median luminance
    L = 0.2126 * r + 0.7152 * g + 0.0722 * b
    med = float(np.median(L[garment])) if garment.any() else 1.0
    shade = np.clip(L / max(med, 1e-4), spec["fold"][0], spec["fold"][1]) ** 1.15
    wool = np.array(spec["wool_srgb"], dtype=np.float32)
    rgb[garment] = wool[None, :] * shade[garment][:, None]
    px[..., :3] = rgb
    img.pixels.foreach_set(px.ravel())
    img.update()
    # specks: refilled from the surrounding non-green paint (gutters too; they
    # are padded again right after)
    pad_gutters(img, coverage & ~speck, 24)
    # left-over check: green texels still on the islands after the refill
    px2 = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px2)
    rgb2 = px2.reshape(h, w, 4)[..., :3]
    mx2, mn2 = rgb2.max(-1), rgb2.min(-1)
    s2 = (mx2 - mn2) / np.maximum(mx2, 1e-6)
    h2 = np.degrees(np.arctan2(np.sqrt(3.0) * (rgb2[..., 1] - rgb2[..., 2]), 2 * rgb2[..., 0] - rgb2[..., 1] - rgb2[..., 2])) % 360.0
    left = coverage & (h2 >= spec["hue"][0]) & (h2 <= spec["hue"][1]) & (s2 >= 0.45) & (mx2 >= 0.35)
    out = {"green_texels": int(green.sum()), "dyed_wool": int(garment.sum()), "specks_refilled": int(speck.sum()),
           "garment_median_luma": round(med, 4), "bright_green_left_on_islands": int(left.sum()),
           "band_m": [round(lo, 3), round(hi, 3)], "atlas": [w, h]}
    # a look at the decision (atlas: wool = dark green, speck = red, rest = grey)
    try:
        dbg = np.zeros((h, w, 4), dtype=np.float32)
        dbg[..., 3] = 1
        dbg[coverage] = (0.35, 0.35, 0.35, 1)
        dbg[garment] = (0.1, 0.5, 0.1, 1)
        dbg[speck] = (0.9, 0.1, 0.1, 1)
        im = bpy.data.images.new(f"{slug}_dye_mask", w, h, alpha=False)
        im.pixels.foreach_set(dbg.ravel())
        im.filepath_raw = str(C.WORK / f"{slug}_dye_mask.png")
        im.file_format = "PNG"
        im.save()
        bpy.data.images.remove(im)
    except Exception as e:  # the mask picture is a look, not a gate
        log(f"  (dye mask picture not written: {e})")
    log(f"  garment dye: {out}")
    return out


def pad_gutters(img, mask, iters):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    m = mask.copy()
    for _ in range(iters):
        acc = np.zeros_like(px)
        cnt = np.zeros((h, w), dtype=np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            sm = np.roll(m, (dy, dx), axis=(0, 1))
            acc += np.roll(px, (dy, dx), axis=(0, 1)) * sm[..., None]
            cnt += sm
        grow = (~m) & (cnt > 0)
        px[grow] = acc[grow] / cnt[grow][:, None]
        m |= grow
        if m.all():
            break
    img.pixels.foreach_set(px.ravel())
    img.update()


# ---------------------------------------------------------------------------
# build one body
# ---------------------------------------------------------------------------

def build(slug, ref):
    t0 = time.time()
    fbx = C.RIGGED / slug / f"{slug}.fbx"
    glb = C.TEXTURED / f"{slug}.glb"
    out = C.OUT / slug / "body.glb"
    reset()

    # -- 1. rigged FBX ------------------------------------------------------
    bpy.ops.import_scene.fbx(filepath=str(fbx))
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    assert len(meshes) == 1, f"{slug}: expected one mesh in the rigged FBX, got {len(meshes)}"
    mesh = meshes[0]
    nb = len(arm.data.bones)
    log(f"{slug}: rigged fbx  bones={nb} verts={len(mesh.data.vertices)} polys={len(mesh.data.polygons)}")

    # -- 2. textured GLB: same mesh? ------------------------------------------
    fco = mesh_co(mesh) @ np.array(mesh.matrix_world)[:3, :3].T
    fuv, flv = loop_uv(mesh), loop_vidx(mesh)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    src = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    assert len(src) == 1, f"{slug}: expected one mesh in textured glb"
    src = src[0]
    gco = mesh_co(src) @ np.array(src.matrix_world)[:3, :3].T
    same = (len(fco) == len(gco) and len(fuv) == len(loop_uv(src))
            and (flv == loop_vidx(src)).all())
    if not same:
        raise SystemExit(f"{slug}: rigged and textured meshes differ in topology -- "
                         "nearest-surface transfer not implemented; refusing to guess")
    uv_err = float(np.abs(fuv - loop_uv(src)).max())
    pos_err = float(np.linalg.norm((fco - fco.mean(0)) - (gco - gco.mean(0)), axis=1).max())
    assert uv_err < 1e-5 and pos_err < 1e-4, f"{slug}: uv_err={uv_err} pos_err={pos_err}"
    log(f"  textured glb matches per vertex/loop (uv max diff {uv_err:.1e}, pos {pos_err:.1e} m)")
    mat = src.data.materials[0]
    mesh.data.materials.clear()
    mesh.data.materials.append(mat)
    for p in mesh.data.polygons:
        p.material_index = 0
    for o in [o for o in bpy.data.objects if o not in before]:
        bpy.data.objects.remove(o, do_unlink=True)
    # unused FBX material blocks
    for m in list(bpy.data.materials):
        if m is not mat and m.users == 0:
            bpy.data.materials.remove(m)

    # -- 3. bake object transforms --------------------------------------------
    bake_world(arm, mesh, Matrix.Identity(4))
    bones = arm.data.bones
    # facing: toes point the way the body faces. Mixamo FBX faces +Z(Y-up) ==
    # -Y in Blender == +Z in glTF. Turn 180 if this one does not.
    toe = sum(((b.tail_local - b.head_local) for b in bones if b.name.endswith("ToeBase")), Vector())
    if toe.y > 0:
        log("  toes point +Y in Blender -> rotating 180 deg so the body faces glTF +Z")
        bake_world(arm, mesh, Matrix.Rotation(math.pi, 4, "Z"))
        toe = -toe

    # -- 4. ground, centre, scale ----------------------------------------------
    co = mesh_co(mesh)
    floor = float(co[:, 2].min())
    hips = bones["mixamorig:Hips"].head_local.copy()
    head_z = bones["mixamorig:Head"].head_local.z
    stature = C.STATURE[slug]
    s = stature * ref["head_ratio"] / (head_z - floor)
    M = Matrix.Scale(s, 4) @ Matrix.Translation((-hips.x, -hips.y, -floor))
    bake_world(arm, mesh, M)
    co = mesh_co(mesh)
    hips_h = bones["mixamorig:Hips"].head_local.z
    log(f"  scale x{s:.4f}: stature {stature} m (bare head), top of mesh {co[:, 2].max():.3f} m, "
        f"hips {hips_h:.3f} m, soles {co[:, 2].min():.4f}")

    # -- 4b. hand roll on reduced-finger rigs ---------------------------------
    hand_fix = fix_hand_roll(arm, ref)

    # -- 5. weights ----------------------------------------------------------
    w0 = weight_stats(mesh)
    set_active(mesh)
    bpy.ops.object.vertex_group_clean(group_select_mode="ALL", limit=0.01, keep_single=True)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    run_repairs(slug, mesh, hips_h, EXTRA_REPAIRS)
    set_active(mesh)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    w1 = weight_stats(mesh)
    log(f"  weights before {w0}")
    log(f"  weights after  {w1}")
    assert w1["unweighted"] == 0 and w1["max_influences"] <= 4 and abs(w1["sum_min"] - 1) < 1e-3

    # -- 6. material + textures -----------------------------------------------
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.8
    for nm in ("Emission Strength",):
        if nm in bsdf.inputs:
            bsdf.inputs[nm].default_value = 0.0
    imgs = {}
    for n in nt.nodes:
        if n.type == "TEX_IMAGE" and n.image:
            to = n.outputs["Color"].links[0].to_node if n.outputs["Color"].links else None
            role = "normal" if (to and to.type == "NORMAL_MAP") else "base"
            imgs[role] = (n, n.image)
    assert "base" in imgs, f"{slug}: no base colour texture in source material"
    if "normal" in imgs and not C.NORMAL_MAP.get(slug, True):
        nt.nodes.remove(imgs["normal"][0])
        nm = next(n for n in nt.nodes if n.type == "NORMAL_MAP")
        nt.nodes.remove(nm)
        del imgs["normal"]
    mask = None
    dye = None
    for role, (node, img) in imgs.items():
        w, h = img.size
        if mask is None or mask.shape != (h, w):
            mask = uv_coverage(mesh, w, h)
            log(f"  uv islands cover {mask.mean() * 100:.1f}% of the {w}x{h} atlas")
        if role == "base":
            dye = dye_garment(slug, mesh, img, hips_h, mask)
        pad_gutters(img, mask, C.GUTTER_PX)
        if w > C.TEX_SIZE:
            img.scale(C.TEX_SIZE, C.TEX_SIZE)
        img.name = f"{slug}_{role}"
        log(f"  texture {role}: {w}x{h} -> {img.size[0]}x{img.size[1]}")
    mat.name = f"{slug}_body"
    mesh.name = f"{slug}_body"
    mesh.data.name = f"{slug}_body"
    arm.name = "Armature"
    mesh.modifiers[0].name = "Armature"

    # -- 7. export ------------------------------------------------------------
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp.glb")
    for o in bpy.context.view_layer.objects:
        o.select_set(o in (arm, mesh))
    bpy.ops.export_scene.gltf(
        filepath=str(tmp), export_format="GLB", use_selection=True,
        export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_tangents=False,
        export_materials="EXPORT", export_image_format="WEBP", export_image_quality=C.WEBP_QUALITY,
        export_vertex_color="NONE", export_attributes=False,
        export_skins=True, export_influence_nb=4, export_all_influences=False,
        export_def_bones=False, export_leaf_bone=False, export_rest_position_armature=True,
        export_animations=False, export_morph=False, export_cameras=False, export_lights=False,
        export_extras=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12, export_draco_generic_quantization=12,
    )
    tmp.replace(out)
    if TWIN:
        # Uncompressed, image-less twin for tools/cast/check_three.mjs (plain
        # GLTFLoader in node has no Draco decoder and no image decoding).
        bpy.ops.export_scene.gltf(
            filepath=str(C.WORK / f"{slug}_twin.glb"), export_format="GLB", use_selection=True,
            export_yup=True, export_materials="NONE", export_image_format="NONE",
            export_skins=True, export_influence_nb=4, export_def_bones=False, export_leaf_bone=False,
            export_animations=False, export_draco_mesh_compression_enable=False)
    kb = out.stat().st_size / 1024
    tris = sum(len(p.vertices) - 2 for p in mesh.data.polygons)

    # Rest matrices of a few bones, for the QC pass to confirm the glTF
    # round-trip did not re-orient the skeleton.
    probe = {b.name: [list(r) for r in b.matrix_local]
             for b in bones if b.name.split(":")[-1] in ("Hips", "Spine2", "LeftArm", "RightForeArm", "LeftUpLeg", "RightFoot", "Head")}
    info = {
        "slug": slug, "file": f"assets/cast/{slug}/body.glb", "kb": round(kb, 1),
        "bones": nb, "finger_chains": (nb - 25) // 8,
        "triangles": tris, "stature_m": stature, "mesh_top_m": round(float(co[:, 2].max()), 3),
        "hips_height_m": round(hips_h, 4), "scale_from_source": round(s, 5),
        "textures": {r: list(i.size) for r, (_, i) in imgs.items()},
        "hand_roll_fix_deg": hand_fix,
        **({"garment_dye": dye} if dye else {}),
        "weights_source": w0, "weights_shipped": w1, "repairs": [[n, z] for n, z in list(REPAIRS.get(slug, [])) + list(EXTRA_REPAIRS)],
        "built": time.strftime("%Y-%m-%dT%H:%M:%S"), "seconds": round(time.time() - t0, 1),
    }
    (C.WORK / f"{slug}_build.json").write_text(json.dumps({**info, "rest_probe": probe}, indent=1))
    log(f"  wrote {out.relative_to(C.GAME)}  {kb:.0f} KB, {tris} tris, {nb} bones ({time.time()-t0:.1f}s)")
    return info


def up_to_date(slug):
    out = C.OUT / slug / "body.glb"
    if not out.exists():
        return False
    deps = [C.RIGGED / slug / f"{slug}.fbx", C.TEXTURED / f"{slug}.glb",
            Path(__file__), Path(C.__file__)]
    return out.stat().st_mtime > max(d.stat().st_mtime for d in deps)


def write_manifest(ref):
    infos = []
    for slug in C.SLUGS:
        p = C.WORK / f"{slug}_build.json"
        if p.exists() and (C.OUT / slug / "body.glb").exists():
            d = json.loads(p.read_text())
            d.pop("rest_probe", None)
            infos.append(d)
    man = {
        "about": "Game-ready gladiator bodies built by tools/cast/build_bodies.py. See tools/cast/README.md.",
        "units": "metres", "up": "+Y", "forward": "+Z", "origin": "on the ground under the hips",
        "skeleton_root": "mixamorig:Hips (three.js name: mixamorigHips)",
        "xbot_hips_height_m": round(ref["hips"] - ref["floor"], 4),
        "bodies": {d["slug"]: d for d in infos},
    }
    (C.OUT / "bodies.json").write_text(json.dumps(man, indent=1))
    log(f"manifest: {len(infos)} bodies -> assets/cast/bodies.json")


def main():
    args = C.script_args(sys.argv)
    force = "--force" in args
    global EXTRA_REPAIRS, TWIN
    TWIN = "--twin" in args
    EXTRA_REPAIRS = []
    slugs = [a for a in args if not a.startswith("--")] or C.SLUGS
    bad = [s for s in slugs if s not in C.SLUGS]
    assert not bad, f"unknown slugs {bad}"
    C.WORK.mkdir(parents=True, exist_ok=True)
    ref = xbot_reference()
    log(f"X Bot reference: height {ref['height']:.3f} m, head-joint ratio {ref['head_ratio']:.4f}, hips {ref['hips']:.3f} m")
    for slug in slugs:
        if not force and up_to_date(slug):
            log(f"{slug}: up to date, skipped")
            continue
        build(slug, ref)
    write_manifest(ref)
    print("BUILD_BODIES_DONE", flush=True)


main()
