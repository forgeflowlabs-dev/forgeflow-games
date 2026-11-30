"""Blender (headless) helper for gen_crowd_masks.py: dump one crowd GLB's
triangles (Y-up positions, glTF UVs) to an .npz.

  blender --background --python tools/crowd_mask_dump.py -- <in.glb> <out.npz>
"""
import sys
import bpy
import numpy as np

src, out = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
o = next(o for o in bpy.context.scene.objects if o.type == "MESH")
me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
me.calc_loop_triangles()
M = o.matrix_world
co = np.array([(M @ v.co)[:] for v in me.vertices], dtype=np.float32)
co = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)          # Blender Z-up -> glTF Y-up
uvl = me.uv_layers.active.data
tri = np.array([list(t.vertices) for t in me.loop_triangles], dtype=np.int32)
# Blender stores v flipped against glTF: v_gltf = 1 - v_blender
uv = np.array([[[uvl[l].uv[0], 1.0 - uvl[l].uv[1]] for l in t.loops] for t in me.loop_triangles], dtype=np.float32)
np.savez(out, co=co, tri=tri, uv=uv)
print("DUMPED", out, len(tri))
