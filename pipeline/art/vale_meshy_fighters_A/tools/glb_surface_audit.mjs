// Surface audit for the halo investigation (2026-12-16): per GLB, the material flags and the geometry facts the
// game's ink outline depends on (ink.ts: back-face hull pushed uPx screen px along the view normal; actors.ts builds
// the hull from the skinned parts with welded normals). Usage: node glb_surface_audit.mjs a.glb b.glb ...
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
  const out = { file: path.basename(path.dirname(f)) + '/' + path.basename(f), materials: [], prims: [] };
  for (const m of root.listMaterials()) {
    const bc = m.getBaseColorTexture(), em = m.getEmissiveTexture();
    const sz = (t) => (t ? t.getSize()?.join('x') + ' ' + t.getMimeType() : null);
    out.materials.push({
      name: m.getName(), doubleSided: m.getDoubleSided(), alphaMode: m.getAlphaMode(), alphaCutoff: m.getAlphaCutoff(),
      baseColorFactor: m.getBaseColorFactor().map((x) => +x.toFixed(3)), baseColorTex: sz(bc),
      emissiveFactor: m.getEmissiveFactor().map((x) => +x.toFixed(3)), emissiveTex: sz(em),
      metallic: m.getMetallicFactor(), roughness: m.getRoughnessFactor(), mrTex: sz(m.getMetallicRoughnessTexture()),
      normalTex: sz(m.getNormalTexture()), aoTex: sz(m.getOcclusionTexture()),
      ext: m.listExtensions().map((e) => e.extensionName),
    });
  }
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL'), col = p.getAttribute('COLOR_0');
    const n = pos.getCount();
    // split normals: vertices that share a position (1e-5 m grid) but not a normal
    const key = new Map(); let splitV = 0, maxAng = 0, sumAng = 0, pairs = 0;
    const a = [0, 0, 0], b = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      pos.getElement(i, a);
      const k = a.map((x) => Math.round(x * 1e5)).join(',');
      const j = key.get(k);
      if (j === undefined) { key.set(k, i); continue; }
      if (!nor) continue;
      nor.getElement(i, a); nor.getElement(j, b);
      const d = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
      const ang = Math.acos(d) * 180 / Math.PI;
      pairs++; sumAng += ang; if (ang > maxAng) maxAng = ang; if (ang > 1) splitV++;
    }
    // unit-length normals and degenerate normals
    let badN = 0; if (nor) for (let i = 0; i < n; i++) { nor.getElement(i, a); const l = Math.hypot(...a); if (Math.abs(l - 1) > 0.02) badN++; }
    const idx = p.getIndices(); const tris = idx ? idx.getCount() / 3 : n / 3;
    const mn = pos.getMin([]), mx = pos.getMax([]);
    out.prims.push({
      mesh: mesh.getName(), material: p.getMaterial()?.getName(), verts: n, tris, uniquePos: key.size,
      seamDupVerts: n - key.size, dupPairsSplitNormal: splitV, meanDupAngle: pairs ? +(sumAng / pairs).toFixed(1) : 0,
      maxDupAngle: +maxAng.toFixed(1), badNormals: badN, hasColor0: !!col, posType: pos.getComponentType(),
      normalized: pos.getNormalized(), bboxMin: mn.map((x) => +x.toFixed(3)), bboxMax: mx.map((x) => +x.toFixed(3)),
    });
  }
  out.nodesScaled = root.listNodes().filter((nd) => nd.getScale().some((s) => Math.abs(s - 1) > 1e-4)).map((nd) => nd.getName() + ':' + nd.getScale().map((s) => +s.toFixed(4)));
  out.skins = root.listSkins().map((s) => s.listJoints().length);
  console.log(JSON.stringify(out));
}
