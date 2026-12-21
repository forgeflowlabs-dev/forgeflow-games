// per clip: duration, max keys on any channel, implied key rate (keys-1)/duration  (2026-12-17 A/B audit)
import { createRequire } from 'module'; import path from 'path';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core'); const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder } = req('meshoptimizer'); await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) { const doc = await io.read(f); const o = {};
  for (const a of doc.getRoot().listAnimations()) { let mx = 0, dur = 0;
    for (const s of a.listSamplers()) { const n = s.getInput().getCount(); const t = s.getInput().getArray(); if (n > mx) mx = n; dur = Math.max(dur, t[n - 1]); }
    o[a.getName()] = +((mx - 1) / dur).toFixed(1); }
  console.log(f.split('/').slice(-2).join('/'), JSON.stringify(o)); }
