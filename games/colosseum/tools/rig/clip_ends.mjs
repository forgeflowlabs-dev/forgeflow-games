// node clip_ends.mjs <clip.glb> [more.glb ...] [--rig=<decomp base.glb>]
//
// Offline check of an armature-only clip file: does its LAST key equal its
// FIRST (the looping-sample bake defect), and where is the head over time?
// Samples the clip with a LoopOnce/clamp action, so t = duration is the real
// last pose, not a wrap back to frame 0. Head height is measured relative to
// the lowest foot bone at t = 0 and scaled to a 1.82 m standing figure, so
// numbers compare across rigs and against the in-game probe.
// Node 22 + the repo's three (resolved from forgeflow-games/node_modules).
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const loader = new GLTFLoader();

function stripVisuals(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
  delete json.images; delete json.textures; delete json.samplers; delete json.materials;
  for (const m of json.meshes || []) for (const p of m.primitives || []) delete p.material;
  let js = Buffer.from(JSON.stringify(json), "utf8");
  const pad = (4 - (js.length % 4)) % 4;
  if (pad) js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const out = Buffer.concat([buf.subarray(0, 12), Buffer.alloc(8), js, buf.subarray(20 + jsonLen)]);
  out.writeUInt32LE(out.length, 8); out.writeUInt32LE(js.length, 12); out.writeUInt32LE(0x4e4f534a, 16);
  return out;
}
const load = (p) => { const b = stripVisuals(readFileSync(p)); return new Promise((res, rej) => loader.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "", res, rej)); };
// Armature-only clip files carry no skin, so the joints load as plain nodes.
const bone = (root, re) => { let b = null; root.traverse((o) => { if (!b && re.test(o.name)) b = o; }); return b; };
const wy = (o) => { o.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).y; };

for (const f of files) {
  const g = await load(f);
  const clip = g.animations[0];
  const root = g.scene;
  const head = bone(root, /^Head$/i), lf = bone(root, /^LeftFoot$/i), rf = bone(root, /^RightFoot$/i);
  const mixer = new THREE.AnimationMixer(root);
  const act = mixer.clipAction(clip);
  act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; act.play();
  const at = (t) => { mixer.setTime(t); root.updateMatrixWorld(true); return { head: wy(head), foot: Math.min(wy(lf), wy(rf)) }; };
  const p0 = at(0);
  const scale = 1.82 / Math.max(1e-6, (p0.head - p0.foot) * 1.075);   // head bone sits ~7% below the crown
  const rows = [];
  const N = 24;
  for (let i = 0; i <= N; i++) { const t = clip.duration * i / N; const p = at(t); rows.push(+(((p.head - p0.foot) * scale)).toFixed(2)); }
  // first vs last key per quaternion track
  let maxEndGap = 0, worst = "";
  for (const tr of clip.tracks) {
    if (!/quaternion$/.test(tr.name)) continue;
    const v = tr.values, n = v.length / 4;
    const a = new THREE.Quaternion(v[0], v[1], v[2], v[3]), b = new THREE.Quaternion(v[(n - 1) * 4], v[(n - 1) * 4 + 1], v[(n - 1) * 4 + 2], v[(n - 1) * 4 + 3]);
    const d = a.angleTo(b); if (d > maxEndGap) { maxEndGap = d; worst = tr.name; }
  }
  // lowest point of the head over the clip and when
  let minI = 0; rows.forEach((h, i) => { if (h < rows[minI]) minI = i; });
  console.log(JSON.stringify({ file: f.split(/[\\/]/).slice(-2).join("/"), dur: +clip.duration.toFixed(3), keys: clip.tracks[0].times.length,
    firstVsLastKeyMaxDeg: +(maxEndGap * 57.3).toFixed(1), worstTrack: worst,
    headY_by_24ths: rows.join(" "), headMin: rows[minI], headMinAtFrac: +(minI / N).toFixed(3), headEnd: rows[N] }));
}
