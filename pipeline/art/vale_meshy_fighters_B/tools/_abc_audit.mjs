// A/B/old audit (2026-12-17): per GLB file size, triangles per primitive, texture sizes + bytes, joints, clips
import { createRequire } from 'module'; import path from 'path'; import fs from 'fs';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core'); const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder } = req('meshoptimizer'); await MeshoptDecoder.ready;
const sharp = (() => { try { return req('sharp'); } catch { return null; } })();
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const out = {};
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f); const r = doc.getRoot();
  const prims = []; for (const m of r.listMeshes()) for (const p of m.listPrimitives()) {
    const idx = p.getIndices(); const n = idx ? idx.getCount() / 3 : p.getAttribute('POSITION').getCount() / 3;
    prims.push({ mat: p.getMaterial()?.getName(), tris: n, verts: p.getAttribute('POSITION').getCount() });
  }
  const tex = []; for (const t of r.listTextures()) { let sz = null; if (sharp) { try { const m = await sharp(Buffer.from(t.getImage())).metadata(); sz = [m.width, m.height]; } catch {} } tex.push({ name: t.getName(), mime: t.getMimeType(), bytes: t.getImage().byteLength, size: sz }); }
  out[f] = { file_bytes: fs.statSync(f).size, tris: prims.reduce((a, b) => a + b.tris, 0), prims, textures: tex,
    joints: r.listSkins().map((s) => s.listJoints().length), clips: r.listAnimations().length };
}
console.log(JSON.stringify(out, null, 1));
