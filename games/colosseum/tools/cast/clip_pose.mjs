// tools/cast/clip_pose.mjs — read a clip GLB written by build_clips.py and sample its pose at any
// time, with no three.js (node, headless). Used by build_moves.mjs for chain pose distances.
//
// The clip format (README "Clips"): one animation, LINEAR, a rotation track on every bone
// (int16-normalised quaternions, or float), one translation track on mixamorig:Hips.
import fs from "node:fs";

const COMP = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5126: [Float32Array, 0] };
const NCOMP = { SCALAR: 1, VEC3: 3, VEC4: 4 };

export function readClip(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
  const jl = b.readUInt32LE(12);
  const gl = JSON.parse(b.toString("utf8", 20, 20 + jl));
  const bo = 20 + jl + 8;
  const acc = (i) => {
    const a = gl.accessors[i];
    const v = gl.bufferViews[a.bufferView];
    const [T, norm] = COMP[a.componentType];
    const n = a.count * NCOMP[a.type];
    const off = bo + (v.byteOffset || 0) + (a.byteOffset || 0);
    const raw = new T(b.buffer.slice(b.byteOffset + off, b.byteOffset + off + n * T.BYTES_PER_ELEMENT));
    const out = new Float64Array(n);
    for (let k = 0; k < n; k++) out[k] = a.normalized && norm ? Math.max(raw[k] / norm, -1) : raw[k];
    return out;
  };
  const anim = gl.animations[0];
  const tracks = {};
  for (const ch of anim.channels) {
    const s = anim.samplers[ch.sampler];
    const name = gl.nodes[ch.target.node].name;
    tracks[`${name}.${ch.target.path}`] = { t: acc(s.input), v: acc(s.output), n: ch.target.path === "rotation" ? 4 : 3 };
  }
  let dur = 0;
  for (const k in tracks) dur = Math.max(dur, tracks[k].t[tracks[k].t.length - 1]);
  return { name: anim.name, tracks, duration: dur };
}

function sampleTrack(tr, t) {
  const T = tr.t, V = tr.v, n = tr.n, last = T.length - 1;
  if (t <= T[0]) return Array.from(V.slice(0, n));
  if (t >= T[last]) return Array.from(V.slice(last * n, last * n + n));
  let i = 0;
  while (i < last && T[i + 1] < t) i++;
  const u = (t - T[i]) / (T[i + 1] - T[i]);
  const a = V.slice(i * n, i * n + n), b = V.slice((i + 1) * n, (i + 1) * n + n);
  if (n === 4) {                                   // nlerp on the short arc (keys are close)
    const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const s = d < 0 ? -1 : 1;
    const q = [0, 1, 2, 3].map((k) => a[k] * (1 - u) + s * b[k] * u);
    const L = Math.hypot(...q);
    return q.map((x) => x / L);
  }
  return [0, 1, 2].map((k) => a[k] * (1 - u) + b[k] * u);
}

/** pose at time t: { rot: {bone: [x,y,z,w]}, hips: [x,y,z] } */
export function poseAt(clip, t) {
  const rot = {};
  let hips = null;
  for (const [k, tr] of Object.entries(clip.tracks)) {
    const [bone, path] = k.split(/\.(?=[a-z]+$)/);
    if (path === "rotation") rot[bone] = sampleTrack(tr, t);
    else hips = sampleTrack(tr, t);
  }
  return { rot, hips };
}

// The body bones whose orientation makes the silhouette (same list build_clips.py checks loops on).
export const BODY_BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm", "LeftHand",
  "RightArm", "RightForeArm", "RightHand", "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"].map((b) => "mixamorig:" + b);

const qAngle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180 / Math.PI;

/** Pose distance between two poses: per-bone local rotation angle over BODY_BONES (deg) and the
 *  hips height difference (m, X Bot). mean / max / the worst bone. */
export function poseDistance(p, q) {
  let sum = 0, max = 0, worst = null;
  for (const b of BODY_BONES) {
    const d = qAngle(p.rot[b], q.rot[b]);
    sum += d;
    if (d > max) { max = d; worst = b.replace("mixamorig:", ""); }
  }
  return { mean_deg: +(sum / BODY_BONES.length).toFixed(1), max_deg: +max.toFixed(1), worst_bone: worst,
    hips_dy_m: +Math.abs(p.hips[1] - q.hips[1]).toFixed(3) };
}
