// UV triangles of a skinned GLB with each triangle's dominant joint and rest centroid (vale_final_A 2026-12-19).
// Used to build texture masks (e.g. protect Hesmi's face skin from a wrap recolour).
//   node uv_tris.mjs <in.glb> <out.json>   -> {"<material>": [[u0,v0,u1,v1,u2,v2, jointName, cx,cy,cz], ...]}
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
const root = doc.getRoot();
const res = {};
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const skin = node.getSkin(); const jn = skin ? skin.listJoints().map((j) => j.getName()) : [];
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial(); const mn = mat ? mat.getName() : 'none';
    const uv = prim.getAttribute('TEXCOORD_0'), pos = prim.getAttribute('POSITION');
    const J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'); const idx = prim.getIndices();
    if (!uv) continue;
    const n = idx ? idx.getCount() : pos.getCount();
    const a = [], b = [], p = [], jj = [], ww = [];
    const tri = (res[mn] ||= []);
    const dom = (i) => { if (!J) return node.getName(); J.getElement(i, jj); W.getElement(i, ww); let k = 0; for (let q = 1; q < 4; q++) if (ww[q] > ww[k]) k = q; return jn[jj[k]] ?? '?'; };
    for (let t = 0; t < n; t += 3) {
      const ids = [0, 1, 2].map((q) => (idx ? idx.getScalar(t + q) : t + q));
      const row = []; const votes = {}; let cx = 0, cy = 0, cz = 0;
      for (const i of ids) { uv.getElement(i, a); row.push(+a[0].toFixed(5), +a[1].toFixed(5)); pos.getElement(i, p); cx += p[0] / 3; cy += p[1] / 3; cz += p[2] / 3; const d = dom(i); votes[d] = (votes[d] || 0) + 1; }
      const best = Object.entries(votes).sort((x, y) => y[1] - x[1])[0][0];
      row.push(best, +cx.toFixed(4), +cy.toFixed(4), +cz.toFixed(4)); tri.push(row);
    }
  }
}
fs.writeFileSync(out, JSON.stringify(res));
for (const [k, v] of Object.entries(res)) { const c = {}; for (const r of v) c[r[6]] = (c[r[6]] || 0) + 1; console.log(k, v.length, 'tris; top joints', Object.entries(c).sort((x, y) => y[1] - x[1]).slice(0, 12).map((e) => e.join(':')).join(' ')); }
