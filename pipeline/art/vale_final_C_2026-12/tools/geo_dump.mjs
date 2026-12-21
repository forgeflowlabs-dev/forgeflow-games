// Decoded geometry of a GLB for UV-space region masks (2026-12-20, final_C).
//   node geo_dump.mjs <in.glb> <out_dir>  -> <out_dir>/<material>.json {pos:[...], uv:[...], idx:[...], skinned, world}
// Positions are written in world space at the rest/bind layout: node world matrix applied (skinned meshes use the
// mesh node's world matrix too; their bind pose sits at the authored rest).
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder } = req('meshoptimizer');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [src, dir] = process.argv.slice(2);
const doc = await io.read(src);
fs.mkdirSync(dir, { recursive: true });
const acc = {};
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  let M = node.getWorldMatrix(); const skin = node.getSkin(); const skinned = !!skin;
  if (skin) {   // quantized skinned mesh: the dequantize transform lives in the inverse bind matrices -> rest world = jointWorld x IBM
    const j = skin.listJoints()[0], ibm = skin.getInverseBindMatrices(); const B = new Array(16); ibm.getElement(0, B);
    const J = j.getWorldMatrix(); M = new Array(16).fill(0);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += J[k * 4 + r] * B[c * 4 + k]; M[c * 4 + r] = s; }
  }
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial()?.getName() || 'none';
    const P = prim.getAttribute('POSITION'), T = prim.getAttribute('TEXCOORD_0'); if (!T) continue;
    const I = prim.getIndices();
    const a = acc[mat] ||= { pos: [], uv: [], idx: [], nodes: [] };
    const base = a.pos.length / 3; a.nodes.push(node.getName() + (skinned ? ' (skinned)' : ''));
    const v = [0, 0, 0], u = [0, 0];
    for (let i = 0; i < P.getCount(); i++) {
      P.getElement(i, v);
      const x = M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], y = M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], z = M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14];
      a.pos.push(+x.toFixed(5), +y.toFixed(5), +z.toFixed(5));
      T.getElement(i, u); a.uv.push(+u[0].toFixed(6), +u[1].toFixed(6));
    }
    if (I) for (let i = 0; i < I.getCount(); i++) a.idx.push(I.getScalar(i) + base);
    else for (let i = 0; i < P.getCount(); i++) a.idx.push(i + base);
  }
}
for (const [m, a] of Object.entries(acc)) {
  fs.writeFileSync(path.join(dir, `${m}.json`), JSON.stringify(a));
  const ys = a.pos.filter((_, i) => i % 3 === 1);
  console.log('[geo]', m, a.pos.length / 3, 'verts', a.idx.length / 3, 'tris', 'y', Math.min(...ys).toFixed(3), Math.max(...ys).toFixed(3), a.nodes.join(','));
}
