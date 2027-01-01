// Bakes movements of a full human skeleton (the SDK store's CC0 move-*.glb: LeftUpLeg / Spine2 / ... bone names) onto the
// game's eleven-bone person (render/gen/bodygen.ts BIPED_RIG) as joint angles, FRAMES a cycle, for the crowd shader's
// pose sheet: node _harness/bake-moves.mjs <folder with the glb files> [preview.png]  ->  src/render/gen/moves.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
const DIR = process.argv[2], PREVIEW = process.argv[3];
const FRAMES = 24;
// state id (AnimState / crowds RANIM), file, clip, options: part (only these joints are used: the rest stays with the hand-made pose), from/to (s), rate
const CLIPS = [
  { a: 1, f: 'move-walk-run', c: 'Walk_Loop', gait: 1, swing: 1.27 },
  { a: 2, f: 'move-walk-run', c: 'Jog_Fwd_Loop', gait: 1 },
  { a: 7, f: 'move-walk-run', c: 'Sprint_Loop', gait: 1 },
  { a: 3, f: 'move-tools', c: 'Hammering' },
  { a: 9, f: 'move-dance', c: 'Dance_Loop' },
  { a: 16, f: 'move-chop', c: 'TreeChopping_Loop' },
  { a: 17, f: 'move-tools', c: 'Shovel Dig' },
  { a: 49, f: 'move-tools', c: 'Mining' },
  { a: 47, f: 'move-farm', c: 'Farm_PlantSeed' },
  { a: 18, f: 'move-fishing', c: 'Fishing_Reel' },
  { a: 8, f: 'move-sword', c: 'Sword_Attack' },
  { a: 55, f: 'move-polearm', c: 'Spear_Thrust' },
  { a: 19, f: 'move-talk', c: 'Idle_Talking_Loop' },
  { a: 20, f: 'move-pray-clap', c: 'Sit_Ground_Idle' },
  { a: 21, f: 'move-cheer', c: 'Cheering_Two_Hands' },
  { a: 56, f: 'move-pray-clap', c: 'Pray' },
  { a: 24, f: 'move-rest', c: 'Kneeling Tired' },
  { a: 52, f: 'move-interact', c: 'Interact' },
  { a: 53, f: 'move-crouch', c: 'Crouch_Idle_Loop' },
  { a: 11, f: 'move-death', c: 'Death01', from: 2.38, to: 2.39 },
];
const PIV = [[0, 0.95, 0], [0, 1.02, 0], [0, 1.47, 0], [0.19, 1.39, 0], [0.215, 1.11, -0.005], [-0.19, 1.39, 0], [-0.215, 1.11, -0.005], [0.095, 0.93, 0], [0.1, 0.5, 0.005], [-0.095, 0.93, 0], [-0.1, 0.5, 0.005]].map((p) => new Vector3(...p));
const PAR = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9];
const HAND = { 4: new Vector3(0.233, 0.79, 0.022), 6: new Vector3(-0.233, 0.79, 0.022) }, SOLE = { 8: new Vector3(0.1, 0.04, 0.0), 10: new Vector3(-0.1, 0.04, 0.0) };
// points that may touch the ground: [bone, point, radius]
const TOUCH = [[8, [0.1, 0.03, 0.15], 0.03], [8, [0.1, 0.05, -0.05], 0.05], [10, [-0.1, 0.03, 0.15], 0.03], [10, [-0.1, 0.05, -0.05], 0.05], [8, [0.1, 0.5, 0], 0.07], [10, [-0.1, 0.5, 0], 0.07],
  [0, [0, 0.93, -0.03], 0.13], [1, [0, 1.3, -0.03], 0.13], [2, [0, 1.63, 0], 0.1], [4, [0.233, 0.79, 0.022], 0.04], [6, [-0.233, 0.79, 0.022], 0.04], [4, [0.215, 1.11, 0], 0.05], [6, [-0.215, 1.11, 0], 0.05]].map(([b, p, r]) => [b, new Vector3(...p), r]);

function load(file) {
  const d = readFileSync(`${DIR}/${file}.glb`), n = d.readUInt32LE(12), j = JSON.parse(d.subarray(20, 20 + n).toString()), bin = d.subarray(20 + n + 8);
  const acc = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type]; const o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Float32Array(a.count * k);
    const sz = { 5126: 4, 5123: 2, 5122: 2, 5121: 1, 5120: 1 }[a.componentType], st = v.byteStride ?? sz * k;
    for (let q = 0; q < a.count; q++) for (let c = 0; c < k; c++) { const at = o + q * st + c * sz; out[q * k + c] = a.componentType === 5126 ? bin.readFloatLE(at) : a.componentType === 5122 ? Math.max(-1, bin.readInt16LE(at) / 32767) : a.componentType === 5123 ? bin.readUInt16LE(at) / 65535 : a.componentType === 5120 ? Math.max(-1, bin.readInt8(at) / 127) : bin.readUInt8(at) / 255; } return out; };
  const par = new Array(j.nodes.length).fill(-1); j.nodes.forEach((q, i) => (q.children ?? []).forEach((c) => { par[c] = i; }));
  const pose = (anim, t) => {
    const T = j.nodes.map((q) => [new Vector3(...(q.translation ?? [0, 0, 0])), new Quaternion(...(q.rotation ?? [0, 0, 0, 1])), new Vector3(...(q.scale ?? [1, 1, 1]))]);
    if (anim) for (const ch of anim.channels) { const s = anim.samplers[ch.sampler], ti = acc(s.input), va = acc(s.output); let i = 0; while (i < ti.length - 2 && ti[i + 1] < t) i++; const f = ti.length < 2 ? 0 : Math.max(0, Math.min(1, (t - ti[i]) / (ti[i + 1] - ti[i] || 1))), e = Math.min(ti.length - 1, i + 1);
      if (ch.target.path === 'rotation') T[ch.target.node][1].fromArray(va, i * 4).slerp(new Quaternion().fromArray(va, e * 4), f); else if (ch.target.path === 'translation') T[ch.target.node][0].fromArray(va, i * 3).lerp(new Vector3().fromArray(va, e * 3), f); }
    const W = [], get = (i) => W[i] ??= (par[i] >= 0 ? get(par[i]).clone() : new Matrix4()).multiply(new Matrix4().compose(...T[i])); j.nodes.forEach((_, i) => get(i));
    const o = {}; j.nodes.forEach((q, i) => { const p = new Vector3(), r = new Quaternion(), s = new Vector3(); W[i].decompose(p, r, s); o[q.name] = { p, r }; }); return o;
  };
  return { j, pose, acc };
}
const frame = (dir, hinge) => { const y = dir.clone().normalize(), x = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize(), z = new Vector3().crossVectors(x, y); return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)); };
const X = new Vector3(1, 0, 0);
const inv = (q) => q.clone().invert();
const eul = (q, prev) => { const e = new Euler().setFromQuaternion(q, 'YXZ'); const wrap = (v, p) => v - Math.round((v - p) / (2 * Math.PI)) * 2 * Math.PI; const cand = [[e.x, e.y, e.z], [Math.PI - e.x, e.y + Math.PI, e.z + Math.PI]].map((c) => c.map((v, i) => wrap(v, prev ? prev[i] : 0)));
  const cost = (c) => c.reduce((a, v, i) => a + (v - (prev ? prev[i] : 0)) ** 2, 0); return cost(cand[0]) <= cost(cand[1]) ? cand[0] : cand[1]; };
const rot = (e) => new Quaternion().setFromEuler(new Euler(e[0], e[1], e[2], 'YXZ'));
/** our figure's point p on bone b in a pose (12 triples: joints 1..10, root rotation, root offset) */
function fk(P, b, p) { const v = p.clone(); for (let k = b; k >= 0; k = PAR[k]) if (k > 0) v.sub(PIV[k]).applyQuaternion(rot(P[k - 1])).add(PIV[k]); return v.sub(PIV[0]).applyQuaternion(rot(P[10])).add(PIV[0]).add(new Vector3(...P[11])); }

const out = [], meta = [];
for (const C of CLIPS) {
  const g = load(C.f), anim = g.j.animations.find((a) => a.name === C.c); if (!anim) throw new Error(`${C.f} ${C.c}`);
  const dur = Math.max(...anim.samplers.map((s) => { const t = g.acc(s.input); return t[t.length - 1]; })), t0 = C.from ?? 0, t1 = C.to ?? dur;
  const B = g.pose(null, 0), legS = B.LeftUpLeg.p.distanceTo(B.LeftLeg.p) + B.LeftLeg.p.distanceTo(B.LeftFoot.p), K = 0.93 / (B.LeftUpLeg.p.y - Math.min(B.LeftToeBase?.p.y ?? 0, B.LeftFoot.p.y) + 0.0 || legS);
  const rows = []; let prev = null, hipX0 = null;
  for (let f = 0; f < FRAMES; f++) {
    const S = g.pose(anim, t0 + ((t1 - t0) * f) / FRAMES);
    const D = (n) => S[n].r.clone().multiply(inv(B[n].r));
    const G = []; G[0] = D('Hips'); G[1] = D('Spine2').slerp(D('Spine1'), 0.25); G[2] = D('Head');
    const limb = (a, b, c, i, tip, sgn) => {
      const u = S[b].p.clone().sub(S[a].p), w = S[c].p.clone().sub(S[b].p);
      // the hinge: across the bend when the limb is bent; else the source bone's own side axis
      const cr = new Vector3().crossVectors(u, w), bend = cr.length() / (u.length() * w.length());
      const ur = PIV[i + 1].clone().sub(PIV[i]), wr = tip.clone().sub(PIV[i + 1]);
      // fallback: our side axis carried by the source bone's own turn from its bind direction to hanging down
      const bindU = B[b].p.clone().sub(B[a].p).normalize(), toUs = new Quaternion().setFromUnitVectors(ur.clone().normalize(), bindU);
      const hf = X.clone().applyQuaternion(toUs).applyQuaternion(S[a].r.clone().multiply(inv(B[a].r)));
      const hc = cr.clone().normalize().multiplyScalar(sgn), k = Math.min(1, Math.max(0, (bend - 0.12) / 0.25)); if (hc.dot(hf) < 0 && bend < 0.3) hc.negate();
      const h = hf.multiplyScalar(1 - k).addScaledVector(hc, k);
      G[i] = frame(u, h).multiply(inv(frame(ur, X))); G[i + 1] = frame(w, h).multiply(inv(frame(wr, X)));
    };
    limb('LeftArm', 'LeftForeArm', 'LeftHand', 3, HAND[4], -1); limb('RightArm', 'RightForeArm', 'RightHand', 5, HAND[6], -1);
    limb('LeftUpLeg', 'LeftLeg', 'LeftFoot', 7, SOLE[8], 1); limb('RightUpLeg', 'RightLeg', 'RightFoot', 9, SOLE[10], 1);
    const P = []; for (let b = 1; b <= 10; b++) P.push(eul(inv(G[PAR[b]]).multiply(G[b]), prev?.[b - 1]));
    P.push(eul(G[0], prev?.[10]));
    hipX0 ??= S.Hips.p.clone(); P.push([C.gait ? (S.Hips.p.x - hipX0.x) * K : 0, 0, C.gait ? 0 : Math.max(-0.25, Math.min(0.25, (S.Hips.p.z - hipX0.z) * K))]);
    // (a longer swing of the thighs: our people walk 2 m a second, the clip 1.3)
    if (C.swing) for (const k of [6, 8]) P[k][0] *= C.swing;
    const low = Math.min(...TOUCH.map(([b, p, r]) => fk(P, b, p).y - r)); P[11][1] = -low;
    rows.push(P); prev = P;
  }
  // the ground a cycle covers: the planted sole's backward way
  let way = 0; if (C.gait) for (let f = 0; f < FRAMES; f++) { const A = rows[f], N = rows[(f + 1) % FRAMES]; const s = [[8, SOLE[8]], [10, SOLE[10]]].map(([b, p]) => [fk(A, b, p), fk(N, b, p)]).sort((q, r) => q[0].y - r[0].y)[0]; way += Math.max(0, s[0].z - s[1].z); }
  // (the seam: the first pose again at the end, its angles written the way the last one's are, so the loop closes)
  rows.push(rows[0].map((e, i) => (i < 11 ? eul(rot(e), rows[FRAMES - 1][i]) : [...e])));
  const seam = Math.max(...rows[FRAMES].slice(0, 11).flatMap((e, i) => e.map((v, k) => { const d = v - rows[FRAMES - 1][i][k]; return Math.abs(d); })));
  out.push(rows); meta.push({ a: C.a, hz: C.from !== undefined ? 0 : +(1 / dur).toFixed(3), way: +way.toFixed(3), name: C.c });
  console.log(C.a, C.c, 's', dur.toFixed(2), 'way', way.toFixed(2), 'seam', seam.toFixed(2), 'off.y', rows.map((r) => r[11][1].toFixed(2)).filter((_, i) => i % 6 === 0).join(' '));
}
const I = new Int16Array(out.length * (FRAMES + 1) * 12 * 3); let q = 0; for (const r of out) for (const P of r) for (const e of P) for (const v of e) I[q++] = Math.max(-32767, Math.min(32767, Math.round(v * 4000)));
writeFileSync(new URL('../src/render/gen/moves.ts', import.meta.url), `// GENERATED by _harness/bake-moves.mjs — do not edit. Movements of a person: CC0 clips of the owner's SDK store (move-*.glb; from\n// Quaternius’ Universal Animation Library and Mesh2Motion, both CC0 1.0), carried over to the game's eleven-bone figure as joint angles. Per clip MOVE_FRAMES + 1 poses (the last is the first again) of 12 triples\n// (joints 1-10 as x y z turns, the root's turn, the root's offset), int16 / 4000, base64.\nexport const MOVE_FRAMES = ${FRAMES};\n/** a: the pose's id, hz: cycles a second, way: metres of ground a cycle covers (gaits) */\nexport const MOVES: readonly { a: number; hz: number; way: number; name: string }[] = ${JSON.stringify(meta)};\nexport const MOVE_DATA = '${Buffer.from(I.buffer).toString('base64')}';\n`);
if (PREVIEW) {
  const cw = 92, chh = 92, cols = 12, W = cw * cols, H = chh * out.length, px = Buffer.alloc(W * H * 3, 245);
  const dot = (x, y, c) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) { const o = (y * W + x) * 3; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; } };
  const line = (a, b, c) => { const n = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1])) + 1; for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; dot(x, y, c); dot(x + 1, y, c); dot(x, y + 1, c); } };
  out.forEach((rows, r) => { for (let c = 0; c < cols; c++) { const P = rows[Math.floor(c * FRAMES / cols)]; const pr = (b, p) => { const v = fk(P, b, p); const x = v.x * 0.5 + v.z * 0.87; return [c * cw + cw / 2 + x * 40, r * chh + chh - 10 - v.y * 40 - (v.x * 0.87 - v.z * 0.5) * 8]; };
    line([c * cw + 4, r * chh + chh - 10], [c * cw + cw - 4, r * chh + chh - 10], [200, 200, 200]);
    line(pr(0, PIV[0]), pr(1, new Vector3(0, 1.42, 0)), [40, 40, 40]); line(pr(2, PIV[2]), pr(2, new Vector3(0, 1.72, 0)), [40, 40, 40]); line(pr(2, new Vector3(0, 1.62, 0)), pr(2, new Vector3(0, 1.62, 0.12)), [40, 40, 40]); line(pr(1, PIV[3]), pr(1, PIV[5]), [40, 40, 40]);
    for (const [i, tip, col] of [[3, HAND[4], [200, 40, 40]], [5, HAND[6], [40, 90, 220]], [7, SOLE[8], [200, 40, 40]], [9, SOLE[10], [40, 90, 220]]]) { line(pr(i, PIV[i]), pr(i, PIV[i + 1]), col); line(pr(i + 1, PIV[i + 1]), pr(i + 1, tip), col); if (i > 6) line(pr(i + 1, tip), pr(i + 1, tip.clone().add(new Vector3(0, -0.02, 0.15))), col); } } });
  const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 2; writeFileSync(PREVIEW, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
