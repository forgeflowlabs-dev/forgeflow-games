import bpy, bmesh, sys
from collections import Counter
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=sys.argv[sys.argv.index("--") + 1])
me_o = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mw = me_o.matrix_world
bm = bmesh.new(); bm.from_mesh(me_o.data); bm.verts.ensure_lookup_table()
seen = set(); isl = []
for v in bm.verts:
    if v.index in seen: continue
    st = [v]; comp = []; seen.add(v.index)
    while st:
        x = st.pop(); comp.append(x.index)
        for e in x.link_edges:
            o = e.other_vert(x)
            if o.index not in seen: seen.add(o.index); st.append(o)
    isl.append(comp)
gn = {g.index: g.name for g in me_o.vertex_groups}
print("verts", len(bm.verts), "islands", len(isl), "materials", [m.name for m in me_o.data.materials])
for comp in sorted(isl, key=len, reverse=True)[:25]:
    ps = [mw @ me_o.data.vertices[i].co for i in comp]
    lo = [min(p[k] for p in ps) for k in range(3)]; hi = [max(p[k] for p in ps) for k in range(3)]
    dom = Counter()
    for i in comp:
        gs = me_o.data.vertices[i].groups
        if gs:
            g = max(gs, key=lambda g: g.weight); dom[gn[g.group]] += 1
    print(len(comp), [round(x, 2) for x in lo], [round(x, 2) for x in hi], dom.most_common(4))
