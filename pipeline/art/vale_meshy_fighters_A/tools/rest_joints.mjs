// fighters_A 2026-12-18: world rest positions of named joints from a skinned GLB (inverse of the inverse bind matrix).
// usage: node rest_joints.mjs a.glb [b.glb ...]
import { createRequire } from 'module';
import path from 'path';
const G = path.join(process.env.APPDATA, 'npm', 'node_modules', '@gltf-transform', 'cli', 'node_modules');
const req = createRequire(path.join(G, 'x.js'));
const { NodeIO } = req('@gltf-transform/core');
const { ALL_EXTENSIONS } = req('@gltf-transform/extensions');
const { MeshoptDecoder } = req('meshoptimizer');
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const want = /(RightArm|RightForeArm|RightHand|LeftArm|LeftForeArm|LeftHand|upper_arm\.R|forearm\.R|hand\.R)$/;
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f); const out = {};
  for (const sk of doc.getRoot().listSkins()) {
    const J = sk.listJoints(), A = sk.getInverseBindMatrices().getArray();
    J.forEach((j, i) => { if (!want.test(j.getName())) return;
      const m = A.slice(i * 16, i * 16 + 16);
      // inverse of a rigid 4x4 (column-major): pos = -R^T t
      const R = [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]], t = [m[12], m[13], m[14]];
      const sc = Math.hypot(m[0], m[1], m[2]);
      const p = [0, 1, 2].map((c) => -(R[0][c] * t[0] + R[1][c] * t[1] + R[2][c] * t[2]) / (sc * sc));
      out[j.getName()] = p.map((x) => +x.toFixed(4)); });
  }
  console.log(f, JSON.stringify(out));
}
