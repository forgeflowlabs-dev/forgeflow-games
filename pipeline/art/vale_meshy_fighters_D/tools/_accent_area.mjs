// accent vs body surface area (m^2, world) per GLB: the game lights the accent material with the team glow
import { createRequire } from 'module'; import path from 'path';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core'); const { ALL_EXTENSIONS } = req('@gltf-transform/extensions'); const { MeshoptDecoder } = req('meshoptimizer');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f); const acc = {};
  for (const node of doc.getRoot().listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const M = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) { const pos = p.getAttribute('POSITION'), idx = p.getIndices(); const a = [0,0,0];
      const W = (i) => { pos.getElement(i, a); return [M[0]*a[0]+M[4]*a[1]+M[8]*a[2], M[1]*a[0]+M[5]*a[1]+M[9]*a[2], M[2]*a[0]+M[6]*a[1]+M[10]*a[2]]; };
      let area = 0; let ymin = 1e9, ymax = -1e9;
      for (let k = 0; k < idx.getCount(); k += 3) { const A = W(idx.getScalar(k)), B = W(idx.getScalar(k+1)), C = W(idx.getScalar(k+2));
        const u = [B[0]-A[0],B[1]-A[1],B[2]-A[2]], v = [C[0]-A[0],C[1]-A[1],C[2]-A[2]];
        area += Math.hypot(u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]) / 2; for (const P of [A,B,C]) { ymin = Math.min(ymin, P[1]); ymax = Math.max(ymax, P[1]); } }
      const k = p.getMaterial()?.getName() === 'accent' ? 'accent' : 'body'; acc[k] = (acc[k] || 0) + area; acc[k + '_y'] = [ymin.toFixed(2), ymax.toFixed(2)]; } }
  console.log(path.basename(path.dirname(f)) + '/' + path.basename(f), 'body', acc.body.toFixed(3), 'accent', (acc.accent||0).toFixed(4), 'share', ((acc.accent||0) / acc.body * 100).toFixed(2) + '%', 'accent y', acc.accent_y, 'body y', acc.body_y);
}
