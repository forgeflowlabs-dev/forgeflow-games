// Topology audit for the halo investigation (2026-12-16): on the welded body surface (positions merged at 0.1 mm),
// count open (boundary) edges, non-manifold edges, connected shells, tiny triangles and back-to-back sheets.
// An inverted-hull outline (ink.ts) draws the back faces pushed 1 px out: open edges, thin sheets and inner shells
// all put ink where there is no silhouette. Usage: node glb_topo_audit.mjs a.glb ...
import { createRequire } from 'module';
import path from 'path';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder } = req('meshoptimizer');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  const root = doc.getRoot();
  // world-ish scale: node scale of the mesh's node (quantized meshes carry it there)
  let P = [], T = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION'), idx = p.getIndices(); const base = P.length;
      const a = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, a);
        P.push([M[0] * a[0] + M[4] * a[1] + M[8] * a[2] + M[12], M[1] * a[0] + M[5] * a[1] + M[9] * a[2] + M[13], M[2] * a[0] + M[6] * a[1] + M[10] * a[2] + M[14]]);
      }
      const n = idx ? idx.getCount() : pos.getCount();
      for (let k = 0; k < n; k += 3) T.push([0, 1, 2].map((j) => base + (idx ? idx.getScalar(k + j) : k + j)));
    }
  }
  // weld at 0.1 mm
  const key = new Map(), W = new Int32Array(P.length);
  P.forEach((p, i) => { const k = p.map((x) => Math.round(x * 1e4)).join(','); if (!key.has(k)) key.set(k, i); W[i] = key.get(k); });
  const E = new Map(), D = new Map(); let tiny = 0, degen = 0; const areas = [];
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  for (const t of T) {
    const w = t.map((i) => W[i]);
    if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) { degen++; continue; }
    const c = cross(sub(P[w[1]], P[w[0]]), sub(P[w[2]], P[w[0]])); const ar = Math.hypot(...c) / 2; areas.push(ar);
    if (ar < 1e-6) tiny++;   // < 1 mm^2
    for (let j = 0; j < 3; j++) { const a = w[j], b = w[(j + 1) % 3]; const k = a < b ? a + '_' + b : b + '_' + a; E.set(k, (E.get(k) || 0) + 1); D.set(k, (D.get(k) || 0) + (a < b ? 1 : -1)); }
  }
  let open = 0, nonman = 0, flipped = 0; for (const [k, v] of E) { if (v === 1) open++; else if (v > 2) nonman++; else if (D.get(k) !== 0) flipped++; }
  // open-edge length (m) and loops
  let openLen = 0; for (const [k, v] of E) if (v === 1) { const [a, b] = k.split('_').map(Number); openLen += Math.hypot(...sub(P[a], P[b])); }
  // shells (union-find over welded verts)
  const par = new Map(); const fnd = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
  for (const t of T) { const w = t.map((i) => W[i]); for (const x of w) if (!par.has(x)) par.set(x, x); const r = fnd(w[0]); par.set(fnd(w[1]), r); par.set(fnd(w[2]), fnd(r)); }
  const shells = new Map(); for (const t of T) { const r = fnd(W[t[0]]); shells.set(r, (shells.get(r) || 0) + 1); }
  const sz = [...shells.values()].sort((a, b) => b - a);
  areas.sort((a, b) => a - b);
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of P) for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], p[j]); mx[j] = Math.max(mx[j], p[j]); }
  console.log(JSON.stringify({
    file: path.basename(path.dirname(f)) + '/' + path.basename(f), tris: T.length, weldedVerts: key.size, edges: E.size,
    openEdges: open, openEdgeLen_m: +openLen.toFixed(2), windingFlipEdges: flipped, nonManifoldEdges: nonman, degenerate: degen, tinyTris_lt1mm2: tiny,
    medianTriArea_mm2: +(areas[areas.length >> 1] * 1e6).toFixed(2), shells: sz.length, shellTris: sz.slice(0, 8),
    height_m: +(mx[1] - mn[1]).toFixed(3),
  }));
}
