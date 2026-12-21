// VALE Meshy pilot, post step (2026-12-16 halo / colour round): the surface a Meshy fighter needs in the game's shading.
// usage: node surface_post.mjs <in.glb> <out.glb> <build dir> <fid>
//   1. the body material (the one with a base-colour texture, not `accent`) takes build/<f>/<f>_orm.png as BOTH its
//      occlusion and metallic-roughness texture (R = AO, G = roughness zones, B = 0: bl_orm.py), metallic 0, rough 1
//      (the factors multiply the map), the same wiring the old fighters ship;
//   2. if build/<f>/<f>_albedo.png exists (bl_repaint.py) it replaces the body's base-colour image (same UVs);
//   3. inside-out CLOSED shells (negative signed volume, open border < 25 % of the shell's edges) get their winding
//      and normals flipped: the game's rest ink draws BACK faces pushed out 1 px (ink.ts), so an inside-out shell is inked
//      over its visible surface. Meshy: Lisvel 13 such shells (931 faces, mostly the head), Dunsom 1 (343), Ardit 5 (1358).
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
const [src, dst, dir, fid] = process.argv.slice(2);
const doc = await io.read(src);
const root = doc.getRoot();
const log = (...a) => console.log('[surface]', ...a);

const body = root.listMaterials().find((m) => m.getName() !== 'accent' && m.getBaseColorTexture());
if (!body) throw new Error('no textured body material');
const ormPath = path.join(dir, `${fid}_orm.png`);
if (fs.existsSync(ormPath)) {
  const t = doc.createTexture(`${fid}_orm`).setImage(fs.readFileSync(ormPath)).setMimeType('image/png');
  body.setOcclusionTexture(t).setOcclusionStrength(1).setMetallicRoughnessTexture(t).setMetallicFactor(0).setRoughnessFactor(1);
  body.getOcclusionTextureInfo().setTexCoord(0); body.getMetallicRoughnessTextureInfo().setTexCoord(0);
  log('ORM attached', ormPath);
} else log('no ORM map, body left as is');
const albPath = path.join(dir, `${fid}_albedo.png`);
// a repaint is only valid for the mesh (UVs) it was painted on: one older than this fighter's raw build belongs to an
// earlier mesh and scrambles the new one (2026-12-17: the Dec 16 lisvel_albedo.png turned lisvel_v5a into camouflage)
const rawPath = path.join(dir, `${fid}_raw.glb`);
const stale = fs.existsSync(albPath) && fs.existsSync(rawPath) && fs.statSync(albPath).mtimeMs < fs.statSync(rawPath).mtimeMs;
if (stale) log('albedo IGNORED (older than the raw build, painted for another mesh):', albPath);
if (fs.existsSync(albPath) && !stale) {
  body.getBaseColorTexture().setImage(fs.readFileSync(albPath)).setMimeType('image/png');
  log('albedo replaced by', albPath);
}

// inside-out closed shells
let flippedShells = 0, flippedTris = 0;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  const pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL'), idx = p.getIndices();
  if (!idx) continue;
  // fighters_A 2026-12-18 (Ervet): the accent primitive is a face SUBSET cut out of a larger surface (her pommel crystal):
  // a nearly closed piece whose signed volume depends on the origin, so the test flipped 71 correct triangles (23 winding
  // flips against the welded neighbours). Accent faces are never a shell of their own: leave them as built.
  if (p.getMaterial() && p.getMaterial().getName() === 'accent') continue;
  const n = pos.getCount(), T = idx.getCount() / 3, a = [0, 0, 0];
  const P = []; for (let i = 0; i < n; i++) P.push(pos.getElement(i, [0, 0, 0]).slice());
  const key = new Map(), W = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = P[i].map((x) => Math.round(x * 1e5)).join(','); if (!key.has(k)) key.set(k, i); W[i] = key.get(k); }
  const tri = (t) => [W[idx.getScalar(t * 3)], W[idx.getScalar(t * 3 + 1)], W[idx.getScalar(t * 3 + 2)]];
  // union-find over welded verts -> shells
  const par = new Int32Array(n).map((_, i) => i); const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < T; t++) { const [i, j, k] = tri(t); par[f(j)] = f(i); par[f(k)] = f(i); }
  const shells = new Map();
  for (let t = 0; t < T; t++) { const r = f(tri(t)[0]); if (!shells.has(r)) shells.set(r, []); shells.get(r).push(t); }
  const flipVerts = new Set();
  for (const ts of shells.values()) {
    let vol = 0; const E = new Map();
    for (const t of ts) {
      const [i, j, k] = tri(t), A = P[i], B = P[j], C = P[k];
      vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
      for (const [u, v] of [[i, j], [j, k], [k, i]]) { const e = u < v ? u + '_' + v : v + '_' + u; E.set(e, (E.get(e) || 0) + 1); }
    }
    let open = 0; for (const c of E.values()) if (c === 1) open++;
    if (vol >= 0 || ts.length < 8 || open > 0.25 * E.size) continue;
    flippedShells++; flippedTris += ts.length;
    for (const t of ts) {
      const i0 = idx.getScalar(t * 3 + 1), i1 = idx.getScalar(t * 3 + 2);
      idx.setScalar(t * 3 + 1, i1); idx.setScalar(t * 3 + 2, i0);
      for (let c = 0; c < 3; c++) flipVerts.add(idx.getScalar(t * 3 + c));
    }
  }
  if (nor) for (const v of flipVerts) { nor.getElement(v, a); nor.setElement(v, [-a[0], -a[1], -a[2]]); }
}
log(`inside-out closed shells flipped: ${flippedShells} (${flippedTris} triangles)`);
await io.write(dst, doc);
log('wrote', dst);
