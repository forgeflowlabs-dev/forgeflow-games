"""VALE Meshy pilot: the ORM map a Meshy fighter is missing (2026-12-16, halo + flat-look investigation).

usage: blender -b -P bl_orm.py -- <fighter>      -> build/<f>/<f>_orm.png (R = baked AO, G = roughness zones, B = 0)

Why (measured, see the audits' "Halo / colour round"): the game's fighter shading reads the ORM roughness per texel
(world_material.ts CHAR_LIGHT: r > 0.82 = CLOTH, a grazing sheen of the albedo along every fold and silhouette;
r < 0.25 = GLASS; between = leather, skin, plate) and weights a baked AO map on the indirect light (CHAR_LIGHT.tone
aoWeight 0.85). The old fighters ship a 256-512 px ORM (AO mean 0.69-0.75, cloth on 16-67 % of texels); Meshy ships
neither, our build set roughness 1 everywhere, so the WHOLE body took the cloth sheen (a pale rim around the kit) and
no AO (no dark masses: a flat, "white with no substance" read).

AO: Cycles bake of the body in its REST pose with every mesh (held weapons included) as occluder.
Roughness: the albedo texel classified by colour (rules below; per fighter a default class + shared overrides), then
a small blur so zone edges do not shimmer.
"""
import os, sys
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PILOT = os.path.dirname(HERE)
FID = sys.argv[sys.argv.index("--") + 1]
OUT = os.path.join(PILOT, "build", FID)
SRC = os.path.join(OUT, f"{FID}_raw.glb")
SIZE = int(os.environ.get("ORM_SIZE", "1024"))

# roughness per class (the game's bands: cloth > 0.82, glass < 0.25, between = leather / skin / plate / lacquer)
R = {"cloth": 0.9, "leather": 0.62, "skin": 0.6, "plate": 0.6, "trim": 0.55, "glass": 0.2}
# per fighter: the class of a texel no rule claims (what most of the kit is made of)
DEFAULT = {"lisvel": "cloth", "dunsom": "cloth", "ardit": "plate", "ilsheta": "cloth", "sukri": "cloth", "marund": "cloth"}


def log(*a):
    print("[orm]", *a, flush=True)


def classify(rgb, fid):
    """rgb: (N,3) display-space 0..1 -> roughness (N,)"""
    mx = rgb.max(1); mn = rgb.min(1); v = mx; s = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0.0)
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    d = np.maximum(mx - mn, 1e-4)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60.0
    out = np.full(len(rgb), R[DEFAULT.get(fid, "cloth")], np.float32)
    skin = (h >= 8) & (h <= 32) & (s >= 0.25) & (s <= 0.55) & (v >= 0.45)
    leather = (h >= 10) & (h <= 45) & (s >= 0.3) & (v < 0.55)
    trim = (h >= 36) & (h <= 58) & (s >= 0.45) & (v >= 0.45)          # gold / brass
    glass = (h >= 160) & (h <= 200) & (s >= 0.45) & (v >= 0.55)       # teal / cyan crystal
    out[leather] = R["leather"]; out[skin] = R["skin"]; out[trim] = R["trim"]; out[glass] = R["glass"]
    return out, {k: float(m.mean()) for k, m in (("skin", skin), ("leather", leather), ("trim", trim), ("glass", glass))}


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
for o in bpy.data.objects:
    if o.type == "ARMATURE":
        o.data.pose_position = "REST"
# the glTF importer adds an "Icosphere" bone-display shape (80 faces, ~1 m): it is not part of the model, and as an
# occluder it blacked out half the AO (measured: AO mean 0.41 with it). Only meshes that carry a material stay.
for o in [o for o in bpy.data.objects if o.type == "MESH" and not any(o.data.materials)]:
    log("dropped non-model mesh", o.name)
    bpy.data.objects.remove(o, do_unlink=True)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
# the body: the mesh whose material samples an image into Base Color
body, base_img = None, None
for o in meshes:
    for m in o.data.materials:
        if not m or not m.use_nodes:
            continue
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links):
                if body is None or len(o.data.polygons) > len(body.data.polygons):
                    body, base_img = o, n.image
assert body is not None, "no textured body mesh"
log("body", body.name, len(body.data.polygons), "faces; albedo", base_img.name, tuple(base_img.size))

# --- AO bake ---------------------------------------------------------------------------------------------------
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = int(os.environ.get("ORM_SAMPLES", "128"))
ao = bpy.data.images.new("vale_ao", SIZE, SIZE, alpha=False, float_buffer=False)
ao.colorspace_settings.name = "Non-Color"
scratch = bpy.data.images.new("vale_scratch", 8, 8)
for m in body.data.materials:
    if not m:
        continue
    m.use_nodes = True
    n = m.node_tree.nodes.new("ShaderNodeTexImage")
    n.image = ao if base_img.name in [x.image.name for x in m.node_tree.nodes if x.type == "TEX_IMAGE" and x.image] else scratch
    m.node_tree.nodes.active = n
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
sc.render.bake.margin = 16   # past the mip footprint at the game camera (dark gutters would bleed into island edges)
sc.world = sc.world or bpy.data.worlds.new("w")
sc.world.light_settings.distance = float(os.environ.get("ORM_AO_DIST", "0.2"))   # metres: crevices and folds, not the whole figure
bpy.ops.object.bake(type="AO", margin=16, use_clear=True)
A = np.empty(SIZE * SIZE * 4, np.float32); ao.pixels.foreach_get(A); A = A.reshape(SIZE, SIZE, 4)[..., 0]
log("AO baked: mean %.3f p10 %.3f p50 %.3f" % (A.mean(), np.percentile(A, 10), np.percentile(A, 50)))
# 2026-12-18 Ilsheta: her Meshy body has MIXED face winding (a face whose normal points into the body casts its AO
# rays inward and bakes black: 40 % of her body faces baked < 0.04, AO mean 0.38 vs Marund 0.73; seen as black flecks
# on the sleeve and fingers). Two-sided bake: once as wound, once with every face reversed; per texel the brighter
# value is the outside one (an enclosed face stays dark both ways). Exported GLB untouched (bake mesh only).
if os.environ.get("ORM_TWO_SIDED", "1" if FID == "ilsheta" else "0") == "1":
    import bmesh
    _bm = bmesh.new(); _bm.from_mesh(body.data); bmesh.ops.reverse_faces(_bm, faces=_bm.faces); _bm.to_mesh(body.data); _bm.free()
    body.data.update()
    bpy.ops.object.bake(type="AO", margin=16, use_clear=True)
    A2 = np.empty(SIZE * SIZE * 4, np.float32); ao.pixels.foreach_get(A2); A2 = A2.reshape(SIZE, SIZE, 4)[..., 0]
    A = np.maximum(A, A2)
    log("AO two-sided: reversed-face bake mean %.3f -> combined mean %.3f p10 %.3f p50 %.3f" % (A2.mean(), A.mean(), np.percentile(A, 10), np.percentile(A, 50)))

# --- roughness zones from the albedo ---------------------------------------------------------------------------
# the repainted albedo (bl_repaint.py) when this fighter has one: its zones are what the game will shade
rep = os.path.join(OUT, f"{FID}_albedo.png")
# (fighters_B fix 2026-12-17: the same staleness rule as surface_post.mjs; an albedo older than the raw build was painted
# for another mesh's UVs, and reading it scrambled the roughness zones - Lisvel v5a's ORM was classified from one)
if os.path.exists(rep) and os.path.getmtime(rep) >= os.path.getmtime(SRC):
    base_img = bpy.data.images.load(rep); log("roughness from the repainted albedo", rep)
elif os.path.exists(rep):
    log("repainted albedo IGNORED (older than the raw build):", rep)
bw, bh = base_img.size
P = np.empty(bw * bh * 4, np.float32); base_img.pixels.foreach_get(P); P = P.reshape(bh, bw, 4)[..., :3]   # display values
if (bw, bh) != (SIZE, SIZE):
    step = bw // SIZE
    P = P[: SIZE * step, : SIZE * step].reshape(SIZE, step, SIZE, step, 3).mean((1, 3))
rough, shares = classify(P.reshape(-1, 3), FID)
rough = rough.reshape(SIZE, SIZE)
# 3x3 box blur twice: zone borders soft over ~2 texels
for _ in range(2):
    pad = np.pad(rough, 1, mode="edge")
    rough = sum(pad[i:i + SIZE, j:j + SIZE] for i in range(3) for j in range(3)) / 9.0
cloth = float((rough > 0.82).mean()); glass = float((rough < 0.25).mean())
log("roughness zones:", {k: round(v, 3) for k, v in shares.items()}, "cloth share %.3f glass share %.3f" % (cloth, glass))

orm = np.zeros((SIZE, SIZE, 4), np.float32)
orm[..., 0] = A; orm[..., 1] = rough; orm[..., 2] = 0.0; orm[..., 3] = 1.0
img = bpy.data.images.new("orm", SIZE, SIZE, alpha=False, float_buffer=False)
img.colorspace_settings.name = "Non-Color"
img.pixels.foreach_set(orm.ravel())
dst = os.path.join(OUT, f"{FID}_orm.png")
img.filepath_raw = dst; img.file_format = "PNG"; img.save()
log("wrote", dst)
