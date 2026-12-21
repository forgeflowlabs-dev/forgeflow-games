"""fighters_C: tris, open (boundary) edges per material and joint count of a GLB. usage: blender -b -P bl_topo.py -- <glb>"""
import sys, json, bpy, bmesh
f = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f)
out = {"tris": 0, "open_edges": {}, "joints": 0}
for o in bpy.context.scene.objects:
    if o.type == "ARMATURE": out["joints"] = max(out["joints"], len(o.data.bones))
    if o.type != "MESH": continue
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    out["tris"] += sum(len(fa.verts) - 2 for fa in bm.faces)
    for e in bm.edges:
        if e.is_boundary:
            mi = e.link_faces[0].material_index; nm = o.data.materials[mi].name if o.data.materials else "?"
            out["open_edges"][nm] = out["open_edges"].get(nm, 0) + 1
    bm.free()
print("TOPO", json.dumps(out))
