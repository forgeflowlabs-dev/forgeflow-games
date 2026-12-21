import sys, os
import bpy, bmesh
import numpy as np
src = sys.argv[sys.argv.index("--") + 1]; side = sys.argv[sys.argv.index("--") + 2]
P = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "meshy", src, "rigged.glb")
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=P)
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
co = np.empty(len(body.data.vertices) * 3); body.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
mw = np.array(body.matrix_world); co = co @ mw[:3, :3].T + mw[:3, 3]
gn = {g.index: g.name for g in body.vertex_groups}
dom = np.array([gn[max(v.groups, key=lambda g: g.weight).group] if len(v.groups) else "-" for v in body.data.vertices])
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
seen = np.zeros(len(bm.verts), bool); isl = []
for v in bm.verts:
    if seen[v.index]: continue
    st = [v]; seen[v.index] = True; ids = []
    while st:
        x = st.pop(); ids.append(x.index)
        for e in x.link_edges:
            w = e.other_vert(x)
            if not seen[w.index]: seen[w.index] = True; st.append(w)
    isl.append(np.array(ids))
sg = 1 if side == "L" else -1
for i in isl:
    c = co[i]
    if (sg * c[:, 0]).max() > 0.42:
        u, n = np.unique(dom[i], return_counts=True); o = np.argsort(-n)[:3]
        print("n=%4d x[%.2f,%.2f] y[%.2f,%.2f] z[%.2f,%.2f]" % (len(i), c[:,0].min(), c[:,0].max(), c[:,1].min(), c[:,1].max(), c[:,2].min(), c[:,2].max()), [(u[k], int(n[k])) for k in o])
