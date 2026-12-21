// Per-primitive bind-pose geometry for UV region masks (2026-12-20): material, positions (mesh-node world space at
// rest), uv0, indices, dominant joint name per vertex. usage: node geo_dump.mjs <in.glb> <out.json>
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { dequantize } = req('@gltf-transform/functions');
const { MeshoptDecoder } = req('meshoptimizer');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [src, out] = process.argv.slice(2);
const doc = await io.read(src);
await doc.transform(dequantize());
const res = [];
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const M = node.getWorldMatrix();
  const skin = node.getSkin(); const jn = skin ? skin.listJoints().map((j) => j.getName()) : [];
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION'), uv = p.getAttribute('TEXCOORD_0'), J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0');
    const n = pos.getCount(); const P = [], U = [], D = [];
    const a = [0, 0, 0], t = [0, 0], j = [0, 0, 0, 0], w = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      pos.getElement(i, a);
      P.push(+(M[0] * a[0] + M[4] * a[1] + M[8] * a[2] + M[12]).toFixed(4), +(M[1] * a[0] + M[5] * a[1] + M[9] * a[2] + M[13]).toFixed(4), +(M[2] * a[0] + M[6] * a[1] + M[10] * a[2] + M[14]).toFixed(4));
      uv ? uv.getElement(i, t) : (t[0] = t[1] = 0); U.push(+t[0].toFixed(5), +t[1].toFixed(5));
      if (J) { J.getElement(i, j); W.getElement(i, w); let b = 0; for (let k = 1; k < 4; k++) if (w[k] > w[b]) b = k; D.push(jn[j[b]] ?? '?'); } else D.push('?');
    }
    const idx = p.getIndices() ? Array.from(p.getIndices().getArray()) : [...Array(n).keys()];
    res.push({ material: p.getMaterial()?.getName(), pos: P, uv: U, bone: D, idx });
  }
}
fs.writeFileSync(out, JSON.stringify(res));
console.log(res.map((r) => `${r.material}: ${r.pos.length / 3} v, ${r.idx.length / 3} t`).join('\n'));
