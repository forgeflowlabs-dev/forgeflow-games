"""Rest-pose geometry of the bow prop (material prop_bow): long axis, where the grip sits relative to the tip line
(= the bow's BACK, away from the string on a braced bow), and where thin string-like vertices sit. 2026-12-17.
usage: blender -b -P bl_bow_geom.py -- <glb> [material]"""
import bpy, sys, json
import numpy as np
a = sys.argv[sys.argv.index("--") + 1:]; mat = a[1] if len(a) > 1 else "prop_bow"
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=a[0])
out = {}
for ob in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
    me = ob.data; names = [m.name if m else "" for m in me.materials]
    if mat not in names: continue
    mi = names.index(mat); idx = sorted({v for p in me.polygons if p.material_index == mi for v in p.vertices})
    M = np.array(ob.matrix_world); co = np.array([(M @ np.array([*me.vertices[i].co, 1.0]))[:3] for i in idx])
    c = co.mean(0); u, s, vt = np.linalg.svd(co - c, full_matrices=False); ax = vt[0]
    t = (co - c) @ ax; lo, hi = co[t < np.quantile(t, 0.03)].mean(0), co[t > np.quantile(t, 0.97)].mean(0)
    mid = co[np.abs(t - (t.min() + t.max()) / 2) < 0.05 * (t.max() - t.min())]
    line = (lo + hi) / 2
    # per mid-slice: the vertex spread perpendicular to the axis (a string shows as a separate cluster)
    perp = mid - line; perp -= np.outer(perp @ ax, ax)
    d2 = vt[1]; proj = perp @ d2; proj3 = perp @ vt[2]
    out[ob.name] = {"n": len(co), "axis": ax.round(3).tolist(), "tip_lo": lo.round(3).tolist(), "tip_hi": hi.round(3).tolist(),
        "mid_mean_minus_tipline": (mid.mean(0) - line).round(3).tolist(), "plane_dir2": d2.round(3).tolist(),
        "mid_proj_dir2_hist": np.histogram(proj, bins=12)[0].tolist(), "mid_proj_dir2_range": [round(float(proj.min()), 3), round(float(proj.max()), 3)],
        "mid_proj_dir3_range": [round(float(proj3.min()), 3), round(float(proj3.max()), 3)], "sv": s.round(2).tolist()}
print("[bow]", json.dumps(out))
