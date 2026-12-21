// Dump decoded geometry per textured material (rest pose, mesh node world matrix applied) for UV-space part masks.
//   node geom_dump.mjs <glb> <out.json>  -> {material: {pos:[...], uv:[...], idx:[...], joint0:[...], weight0:[...] , bones:[names]}}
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
const [src, out] = process.argv.slice(2);
const doc = await io.read(src);
const res = {};
function mul(m, v) { return [m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]]; }
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const M = node.getWorldMatrix();
  const skin = node.getSkin();
  const bones = skin ? skin.listJoints().map((j) => j.getName()) : [];
  for (const p of mesh.listPrimitives()) {
    const mat = p.getMaterial(); if (!mat || !mat.getBaseColorTexture()) continue;
    const name = mat.getName();
    const P = p.getAttribute('POSITION'), U = p.getAttribute('TEXCOORD_0'), I = p.getIndices();
    const J = p.getAttribute('JOINTS_0'), Wt = p.getAttribute('WEIGHTS_0');
    const r = res[name] || (res[name] = { pos: [], uv: [], idx: [], joint0: [], bones, node: node.getName() });
    const base = r.pos.length / 3;
    const t = [], e = [];
    for (let i = 0; i < P.getCount(); i++) {
      const v = mul(M, P.getElement(i, t)); r.pos.push(+v[0].toFixed(4), +v[1].toFixed(4), +v[2].toFixed(4));
      const uv = U.getElement(i, t); r.uv.push(+uv[0].toFixed(5), +uv[1].toFixed(5));
      if (J && Wt) { const jj = J.getElement(i, []), ww = Wt.getElement(i, []); let k = 0; for (let q = 1; q < 4; q++) if (ww[q] > ww[k]) k = q; r.joint0.push(jj[k]); }
    }
    const ia = I.getArray(); for (let i = 0; i < ia.length; i++) r.idx.push(ia[i] + base);
  }
}
fs.writeFileSync(out, JSON.stringify(res));
for (const [k, v] of Object.entries(res)) {
  const ys = v.pos.filter((_, i) => i % 3 === 1);
  console.log(k, 'verts', v.pos.length / 3, 'tris', v.idx.length / 3, 'y', Math.min(...ys).toFixed(3), Math.max(...ys).toFixed(3), 'bones', v.bones.length);
}
