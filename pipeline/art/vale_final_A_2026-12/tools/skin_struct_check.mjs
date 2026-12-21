// Structural identity check of a skin GLB against its base model (vale_final_A 2026-12-19): the recolour must keep the
// mesh, skeleton, sockets and every vertex exactly (hands / weapon / limbs unchanged); only base-colour images may differ
// and animations must be gone. Compares node names + rest TRS, skin joints + inverse bind matrices, every primitive's
// POSITION / NORMAL / TEXCOORD_0 / JOINTS_0 / WEIGHTS_0 / indices (exact), materials (non-base-colour props) and images.
//   node skin_struct_check.mjs <base.glb> <skin.glb>   -> prints a JSON verdict; exit 1 on any mismatch
import { createRequire } from 'module';
import path from 'path';
import crypto from 'crypto';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder } = req('meshoptimizer');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const h = (a) => (a ? crypto.createHash('sha1').update(Buffer.from(a.getArray().buffer, a.getArray().byteOffset, a.getArray().byteLength)).digest('hex').slice(0, 12) : null);
async function sig(f) {
  const doc = await io.read(f); const r = doc.getRoot();
  const nodes = r.listNodes().map((n) => [n.getName(), n.getTranslation().map((x) => +x.toFixed(6)), n.getRotation().map((x) => +x.toFixed(6)), n.getScale().map((x) => +x.toFixed(6))]);
  const skins = r.listSkins().map((s) => [s.listJoints().map((j) => j.getName()), h(s.getInverseBindMatrices())]);
  const prims = [];
  for (const n of r.listNodes()) { const m = n.getMesh(); if (!m) continue;
    for (const p of m.listPrimitives()) prims.push([n.getName(), p.getMaterial()?.getName(), ...['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'].map((k) => h(p.getAttribute(k))), h(p.getIndices()), p.getAttribute('POSITION').getCount()]); }
  const mats = r.listMaterials().map((m) => [m.getName(), m.getBaseColorFactor(), !!m.getNormalTexture(), h2(m.getNormalTexture()), h2(m.getMetallicRoughnessTexture()), h2(m.getOcclusionTexture()), m.getEmissiveFactor(), m.getAlphaMode(), m.getDoubleSided()]);
  const base = Object.fromEntries(r.listMaterials().map((m) => [m.getName(), h2(m.getBaseColorTexture())]));
  return { nodes, skins, prims, mats, base, anims: r.listAnimations().length, tris: prims.length };
}
function h2(t) { return t ? crypto.createHash('sha1').update(t.getImage()).digest('hex').slice(0, 12) : null; }
const [a, b] = await Promise.all(process.argv.slice(2, 4).map(sig));
const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const out = {
  nodes_same: eq(a.nodes, b.nodes), node_count: a.nodes.length,
  skeleton_same: eq(a.skins, b.skins), joints: a.skins.map((s) => s[0].length),
  geometry_same: eq(a.prims, b.prims), primitives: a.prims.length, vertices: a.prims.reduce((s, p) => s + p[p.length - 1], 0),
  materials_same_except_basecolor: eq(a.mats, b.mats),
  basecolor_changed: Object.keys(a.base).filter((k) => a.base[k] !== b.base[k]),
  anims_base: a.anims, anims_skin: b.anims,
};
out.ok = out.nodes_same && out.skeleton_same && out.geometry_same && out.materials_same_except_basecolor && out.anims_skin === 0;
console.log(JSON.stringify(out));
process.exit(out.ok ? 0 : 1);
