"""inspect a Meshy rigged.glb for the v3x weapon split: bones, hand heads, x-histogram of vertices by dominant bone.
blender -b -P _v3x_inspect.py -- <src>"""
import sys, os, json
import bpy
import numpy as np
src = sys.argv[sys.argv.index("--") + 1]
P = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "meshy", src, "rigged.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=P)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
body = next(o for o in bpy.context.scene.objects if o.type == "MESH")
print("ARM", arm.name, tuple(round(x, 3) for x in arm.matrix_world.translation), arm.rotation_euler[:], arm.scale[:])
print("BODY", body.name, body.matrix_world.to_euler()[:], body.parent.name if body.parent else None)
for b in arm.data.bones:
    h = arm.matrix_world @ b.head_local
    if any(k in b.name for k in ("Hand", "Arm", "Head", "Hips", "Foot", "Spine2", "Neck")) and "Index" not in b.name and "Thumb" not in b.name and "Middle" not in b.name and "Ring" not in b.name and "Pinky" not in b.name:
        print("BONE %-28s %s" % (b.name, tuple(round(x, 3) for x in h)))
print("all bones", len(arm.data.bones), [b.name for b in arm.data.bones if not b.name.startswith("mixamorig")][:40])
co = np.empty(len(body.data.vertices) * 3); body.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
mw = np.array(body.matrix_world); co = co @ mw[:3, :3].T + mw[:3, 3]
print("verts", len(co), "bbox", co.min(0).round(3), co.max(0).round(3))
gn = {g.index: g.name for g in body.vertex_groups}
dom = [gn[max(v.groups, key=lambda g: g.weight).group] if len(v.groups) else "-" for v in body.data.vertices]
dom = np.array(dom)
for lo, hi in ((-2, -0.9), (-0.9, -0.7), (-0.7, -0.55), (-0.55, -0.4), (0.4, 0.55), (0.55, 0.7), (0.7, 0.9), (0.9, 2)):
    m = (co[:, 0] >= lo) & (co[:, 0] < hi)
    if m.sum():
        u, c = np.unique(dom[m], return_counts=True)
        o = np.argsort(-c)[:6]
        print("x[%.2f,%.2f) n=%d z[%.2f,%.2f]" % (lo, hi, m.sum(), co[m, 2].min(), co[m, 2].max()), [(u[i], int(c[i])) for i in o])
# islands (loose parts)
import bmesh
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
seen = np.zeros(len(bm.verts), bool); isl = []
for v in bm.verts:
    if seen[v.index]:
        continue
    st = [v]; seen[v.index] = True; ids = []
    while st:
        x = st.pop(); ids.append(x.index)
        for e in x.link_edges:
            w = e.other_vert(x)
            if not seen[w.index]:
                seen[w.index] = True; st.append(w)
    isl.append(ids)
isl.sort(key=len, reverse=True)
print("islands", len(isl), [len(i) for i in isl[:12]])
for i in isl[:12]:
    c = co[i]
    print("  island n=%d bbox %s %s" % (len(i), c.min(0).round(2), c.max(0).round(2)))
print("AUX bones (dominant verts):")
for n in sorted(set(dom)):
    if n.startswith("mixamorig") and "Hand" not in n:
        continue
    m = dom == n
    b = arm.data.bones.get(n)
    par = b.parent.name if (b and b.parent) else None
    print("  %-26s n=%4d parent=%-24s bbox %s %s" % (n, m.sum(), par, co[m].min(0).round(2), co[m].max(0).round(2)))
