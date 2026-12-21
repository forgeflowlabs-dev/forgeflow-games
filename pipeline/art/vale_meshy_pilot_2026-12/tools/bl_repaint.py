"""VALE Meshy pilot: free colour-blocking repaint of a Meshy albedo (2026-12-16, Lisvel "white with no substance").

usage: blender -b -P bl_repaint.py -- <fighter>      -> build/<f>/<f>_albedo.png (same size and UVs as the body's albedo)

Measured (halo / colour round): Meshy reproduced Lisvel's concept faithfully, and the concept itself is a cream-white
kit (Meshy albedo: 64 % of texels at display luma > 0.65, mean saturation 0.18; the old Lisvel 12 % / 0.15 but mean
luma 0.43 with dark leather and blue cloth masses). So the fix is a repaint, not a pipeline grade: every texel of a
PALE CLOTH class (low saturation, light, warm-neutral hue) is recoloured per body region to a mid-value target colour,
keeping its own painted strokes (luma ratio to the region's median, with a local-contrast lift), so folds and brush
detail survive. Skin, the blue trousers, boots, the bow and the visor (other hues / saturations) are untouched.
Region = the face's dominant deform group (the VALE_BIPED_1 names), faces rasterised into the UV atlas, gutters
filled by dilation so the texture's mip chain does not bleed old cream into the new colours.
"""
import os, sys
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PILOT = os.path.dirname(HERE)
FID = sys.argv[sys.argv.index("--") + 1]
OUT = os.path.join(PILOT, "build", FID)
SRC = os.path.join(OUT, f"{FID}_raw.glb")


def hexc(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


# per fighter: region (deform groups) -> target display colour for the pale-cloth texels; CONTRAST = local lift.
# Targets stay at HSV saturation <= 0.40 (tokens art.skins.never: no reserved hue above 40 %; the game lifts chroma itself)
PLANS = {
    "lisvel": {
        "pale": {"s_max": 0.32, "v_min": 0.50, "h_lo": 15.0, "h_hi": 70.0},
        "regions": [
            (("head", "x_headtop", "x_headfront", "x_aux019", "neck"), hexc("#46706C")),          # hood / cap: muted teal
            (("chest", "spine", "x_spinemid", "shoulder.L", "shoulder.R"), hexc("#56694A")),     # tunic: forest green
            (("upper_arm.L", "upper_arm.R", "forearm.L", "forearm.R"), hexc("#677A57")),        # sleeves: lighter moss
            (("hips", "thigh.L", "thigh.R", "x_quiver", "root"), hexc("#745A46")),              # skirt, belt, quiver: leather
        ],
        "contrast": 1.35,
    },
}
P = PLANS.get(FID)
if P is None:
    print("[repaint] no plan for", FID, "- nothing to do"); sys.exit(0)


def log(*a):
    print("[repaint]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
body, img = None, None
for o in bpy.data.objects:
    if o.type != "MESH" or not any(o.data.materials):
        continue
    for m in o.data.materials:
        for n in (m.node_tree.nodes if m and m.use_nodes else []):
            if n.type == "TEX_IMAGE" and n.image and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links):
                if body is None or len(o.data.polygons) > len(body.data.polygons):
                    body, img = o, n.image
w, h = img.size
px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
rgb = px[..., :3].copy()
log("albedo", img.name, (w, h))

# dominant deform group per vertex -> region per face
names = [g.name for g in body.vertex_groups]
reg_of_group = {}
for ri, (groups, _) in enumerate(P["regions"]):
    for g in groups:
        if g in names:
            reg_of_group[names.index(g)] = ri
vdom = np.full(len(body.data.vertices), -1, np.int32)
for v in body.data.vertices:
    best, bw = -1, 0.0
    for ge in v.groups:
        if ge.weight > bw:
            best, bw = ge.group, ge.weight
    vdom[v.index] = reg_of_group.get(best, -1)
# raster faces into a region map (-1 = no repaint region, -2 = no face)
regmap = np.full((h, w), -2, np.int16)
uv = body.data.uv_layers.active.data
body.data.calc_loop_triangles()
for t in body.data.loop_triangles:
    vs = [vdom[i] for i in t.vertices]
    r = max(set(vs), key=vs.count)
    Q = np.array([uv[l].uv[:] for l in t.loops]) * [w, h]
    x0, y0 = np.floor(Q.min(0)).astype(int); x1, y1 = np.ceil(Q.max(0)).astype(int)
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, w), min(y1, h)
    if x1 <= x0 or y1 <= y0:
        continue
    xs, ys = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
    a, b, c = Q
    e = lambda p, q: (q[0] - p[0]) * (ys - p[1]) - (q[1] - p[1]) * (xs - p[0])
    w0, w1, w2 = e(b, c), e(c, a), e(a, b)
    ins = ((w0 >= 0) & (w1 >= 0) & (w2 >= 0)) | ((w0 <= 0) & (w1 <= 0) & (w2 <= 0))
    regmap[(ys[ins] - 0.5).astype(int), (xs[ins] - 0.5).astype(int)] = r
# fill gutters: nearest face region by repeated dilation (8 px is past the bake margin and the 2048 -> mip 3 footprint)
for _ in range(10):
    empty = regmap == -2
    if not empty.any():
        break
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        sh = np.roll(regmap, (dy, dx), (0, 1))
        take = empty & (sh != -2)
        regmap[take] = sh[take]; empty = regmap == -2

# pale-cloth texels
mx = rgb.max(2); mn = rgb.min(2); s = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
d = np.maximum(mx - mn, 1e-4); r_, g_, b_ = rgb[..., 0], rgb[..., 1], rgb[..., 2]
hue = np.where(mx == r_, ((g_ - b_) / d) % 6, np.where(mx == g_, (b_ - r_) / d + 2, (r_ - g_) / d + 4)) * 60
pc = P["pale"]
pale = (s <= pc["s_max"]) & (mx >= pc["v_min"]) & (((hue >= pc["h_lo"]) & (hue <= pc["h_hi"])) | (s < 0.08))
L = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
out = rgb.copy()
for ri, (_, col) in enumerate(P["regions"]):
    m = pale & (regmap == ri)
    if not m.any():
        continue
    ref = np.median(L[m])
    k = 1.0 + P["contrast"] * (L[m] / ref - 1.0)          # the painted strokes, lifted
    out[m] = np.clip(col[None, :] * k[:, None], 0, 1)
    log("region %d: %d texels (%.1f %% of the atlas) median luma %.3f -> target %s" % (ri, m.sum(), 100 * m.mean(), ref, np.round(col, 3)))
# soften the class edge by one texel (a 3x3 mean on the changed mask's border only)
chg = np.any(np.abs(out - rgb) > 1e-4, axis=2)
pad = np.pad(out, ((1, 1), (1, 1), (0, 0)), mode="edge")
blur = sum(pad[i:i + h, j:j + w] for i in range(3) for j in range(3)) / 9.0
cp = np.pad(chg, 1, mode="edge"); border = chg != (sum(cp[i:i + h, j:j + w].astype(np.int8) for i in range(3) for j in range(3)) == 9)
out[border] = blur[border]
Lo = out.reshape(-1, 3) @ np.array([0.2126, 0.7152, 0.0722], np.float32)
mxo = out.max(2); mno = out.min(2); so = np.where(mxo > 1e-4, (mxo - mno) / np.maximum(mxo, 1e-4), 0)
log("atlas before: mean luma %.3f, luma>0.65 %.2f, mean sat %.3f | after: %.3f, %.2f, %.3f" % (
    L.mean(), (L > 0.65).mean(), s.mean(), Lo.mean(), (Lo > 0.65).mean(), so.mean()))
px[..., :3] = out
im2 = bpy.data.images.new(f"{FID}_albedo", w, h, alpha=False)
im2.pixels.foreach_set(px.ravel())
dst = os.path.join(OUT, f"{FID}_albedo.png")
im2.filepath_raw = dst; im2.file_format = "PNG"; im2.save()
log("wrote", dst)
