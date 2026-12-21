// Skin variant GLBs for VALE (2026-12-17). The catalog's SkinDef.model is "mesh + skeleton (no clips needed: clips come
// from the fighter's base model by bone name)" (games/vale/src/contracts/catalog.ts) and the game has no texture-override
// or tint field for a body, so a recolour ships as its own small model: the base GLB's mesh, skeleton, sockets, normal and
// ORM maps, with the recoloured base-colour images, and WITHOUT the animations (the base model already carries them).
//   node skin_variant.mjs dump  <base.glb> <dir>              -> <dir>/<material>.<ext> (each base-colour image as shipped)
//   node skin_variant.mjs build <base.glb> <dir> <out.glb>    <- <dir>/<material>.webp replaces that material's base colour
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { prune } = req('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder } = req('meshoptimizer');
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const [mode, src, dir, out] = process.argv.slice(2);
const doc = await io.read(src);
const root = doc.getRoot();
const ext = (m) => (m === 'image/webp' ? 'webp' : m === 'image/png' ? 'png' : 'jpg');
const mats = root.listMaterials().filter((m) => m.getBaseColorTexture());
if (mode === 'dump') {
  fs.mkdirSync(dir, { recursive: true });
  for (const m of mats) {
    const t = m.getBaseColorTexture();
    const users = mats.filter((x) => x.getBaseColorTexture() === t).length;
    fs.writeFileSync(path.join(dir, `${m.getName()}.${ext(t.getMimeType())}`), t.getImage());
    console.log('[dump]', m.getName(), t.getMimeType(), t.getImage().length, 'bytes', users > 1 ? `(shared by ${users} materials)` : '');
  }
} else if (mode === 'build') {
  for (const m of mats) {
    const f = path.join(dir, `${m.getName()}.webp`);
    if (!fs.existsSync(f)) { console.log('[build] keep', m.getName()); continue; }
    const t = doc.createTexture(`${m.getName()}_skin`).setImage(fs.readFileSync(f)).setMimeType('image/webp');
    const old = m.getBaseColorTexture(), info = m.getBaseColorTextureInfo();
    const [wrapS, wrapT, minF, magF] = [info.getWrapS(), info.getWrapT(), info.getMinFilter(), info.getMagFilter()];
    m.setBaseColorTexture(t);
    m.getBaseColorTextureInfo().setWrapS(wrapS).setWrapT(wrapT).setMinFilter(minF).setMagFilter(magF);
    console.log('[build] recolour', m.getName(), old.getImage().length, '->', t.getImage().length, 'bytes');
  }
  const na = root.listAnimations().length;
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(prune({ keepLeaves: true, keepAttributes: true, keepIndices: true, keepSolidTextures: true }));
  await io.write(out, doc);
  console.log('[build] animations dropped', na, '->', out, fs.statSync(out).size, 'bytes');
} else throw new Error('mode dump|build');
