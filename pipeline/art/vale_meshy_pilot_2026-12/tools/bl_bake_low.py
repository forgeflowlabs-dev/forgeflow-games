"""VALE Meshy pilot v4: bake the meshy-7.5 high-poly's textures onto its low-poly (BUILD_SPEC '~10k tris with 4K detail').

usage: blender -b -P bl_bake_low.py -- <dir> [size=4096] [low=low.glb]
  <dir>/high.glb : multi-image-to-3d model (textured, PBR)
  <dir>/low.glb  : its add_low_poly output (UVs + normal map, no colour per Meshy docs; measured here)
writes <dir>/low_baked.glb: the low mesh with base colour + tangent normal (+ roughness/metallic when the high has them)
baked selected-to-active (Cycles, CPU), cage extrusion from the bounding size, margin 16 px, and a report of what the
low-poly carried on arrival (UV layers, images) so the 'does the low-poly carry UVs + texture' unknown is answered.
"""
import json, os, sys
import bpy
import numpy as np

A = sys.argv[sys.argv.index("--") + 1:]
D = A[0]; SIZE = int(A[1]) if len(A) > 1 else 4096; LOWF = A[2] if len(A) > 2 else "low.glb"


def log(*a):
    print("[bake]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)


def imp(f):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(D, f))
    objs = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    return objs


def describe(objs):
    out = []
    for o in objs:
        imgs = []
        for m in o.data.materials:
            if m and m.use_nodes:
                for n in m.node_tree.nodes:
                    if n.type == "TEX_IMAGE" and n.image:
                        socks = [l.to_socket.name for l in n.outputs[0].links]
                        imgs.append({"image": n.image.name, "size": list(n.image.size), "to": socks})
        out.append({"name": o.name, "tris": sum(len(p.vertices) - 2 for p in o.data.polygons),
                    "uv_layers": [u.name for u in o.data.uv_layers], "images": imgs})
    return out


hi = imp("high.glb"); lo = imp(LOWF)
rep = {"high": describe(hi), "low": describe(lo)}
log(json.dumps(rep))


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


H = join(hi, "HIGH"); L = join(lo, "LOW")
hb = np.array([H.matrix_world @ v.co for v in H.data.vertices]); lb = np.array([L.matrix_world @ v.co for v in L.data.vertices])
rep["bbox_high"] = [hb.min(0).round(4).tolist(), hb.max(0).round(4).tolist()]
rep["bbox_low"] = [lb.min(0).round(4).tolist(), lb.max(0).round(4).tolist()]
log("bbox high", rep["bbox_high"], "low", rep["bbox_low"])
if not L.data.uv_layers:
    log("low has no UVs: smart-uv-projecting")
    bpy.context.view_layer.objects.active = L; bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(island_margin=0.003); bpy.ops.object.mode_set(mode="OBJECT")
    rep["low_uv_generated"] = True

# which channels does the high carry? (Principled inputs fed by an image)
hm = H.data.materials[0]
hp = next(n for n in hm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
chan = {s: bool(hp.inputs[s].links) for s in ("Base Color", "Roughness", "Metallic", "Normal")}
log("high channels", chan)

sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 8
sc.render.bake.use_selected_to_active = True
ext = float(np.linalg.norm(hb.max(0) - hb.min(0))) * 0.012
sc.render.bake.cage_extrusion = ext; sc.render.bake.max_ray_distance = ext * 2.5; sc.render.bake.margin = 16
log("cage extrusion %.4f m" % ext)

# LOW gets a fresh material with one image node per pass
for m in list(L.data.materials):
    pass
L.data.materials.clear()
lm = bpy.data.materials.new("low_baked"); lm.use_nodes = True; L.data.materials.append(lm)
lp = next(n for n in lm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
imgs = {}


def target(name, noncolor):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=False, float_buffer=False)
    if noncolor:
        im.colorspace_settings.name = "Non-Color"
    n = lm.node_tree.nodes.new("ShaderNodeTexImage"); n.image = im
    imgs[name] = (im, n)
    return n


def bake(kind, name, noncolor, **kw):
    n = target(name, noncolor)
    for _, (im, nn) in imgs.items():
        nn.select = False
    n.select = True; lm.node_tree.nodes.active = n
    bpy.ops.object.select_all(action="DESELECT"); H.select_set(True); L.select_set(True)
    bpy.context.view_layer.objects.active = L
    bpy.ops.object.bake(type=kind, **kw)
    im = imgs[name][0]; im.filepath_raw = os.path.join(D, name + ".png"); im.file_format = "PNG"; im.save()
    log("baked", kind, "->", im.filepath_raw)


# base colour: DIFFUSE colour only (no lighting)
sc.render.bake.use_pass_direct = False; sc.render.bake.use_pass_indirect = False; sc.render.bake.use_pass_color = True
bake("DIFFUSE", "low_basecolor", False, pass_filter={"COLOR"})
bake("NORMAL", "low_normal", True, normal_space="TANGENT")
if chan["Roughness"]:
    bake("ROUGHNESS", "low_roughness", True)
if chan["Metallic"]:
    # Blender has no METALLIC bake type: route metallic into emission on the high, bake EMIT, restore
    nt = hm.node_tree; src = hp.inputs["Metallic"].links[0].from_socket
    em = hp.inputs["Emission Color"]; old = [l.from_socket for l in em.links]; st = hp.inputs["Emission Strength"].default_value
    nt.links.new(src, em); hp.inputs["Emission Strength"].default_value = 1.0
    bake("EMIT", "low_metallic", True)
    for l in list(em.links):
        nt.links.remove(l)
    for s in old:
        nt.links.new(s, em)
    hp.inputs["Emission Strength"].default_value = st

# wire the baked maps on LOW and export it alone
nt = lm.node_tree
nt.links.new(imgs["low_basecolor"][1].outputs["Color"], lp.inputs["Base Color"])
nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(imgs["low_normal"][1].outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], lp.inputs["Normal"])
if "low_roughness" in imgs:
    nt.links.new(imgs["low_roughness"][1].outputs["Color"], lp.inputs["Roughness"])
if "low_metallic" in imgs:
    nt.links.new(imgs["low_metallic"][1].outputs["Color"], lp.inputs["Metallic"])
bpy.ops.object.select_all(action="DESELECT"); L.select_set(True); bpy.context.view_layer.objects.active = L
bpy.ops.export_scene.gltf(filepath=os.path.join(D, "low_baked.glb"), use_selection=True, export_format="GLB",
                          export_image_format="AUTO")
rep["low_baked"] = os.path.join(D, "low_baked.glb")
json.dump(rep, open(os.path.join(D, "bake_report.json"), "w"), indent=1)
log("wrote", rep["low_baked"])
