// node clip_diff.mjs <dirA> <dirB> [clipName ...]
//
// Compare two sets of baked clip files (<dir>/<body>/<clip>.glb) key by key:
// the largest difference over every key EXCEPT the last, and on the last key
// alone (rotation tracks in degrees, position tracks in rig units). A bake fix that only touches one-shot endings must show ~0 on the
// first number and a real difference on the second.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const [A, B, ...only] = process.argv.slice(2);

// Read accessors straight from the GLB (no three needed): every animation
// sampler's input/output arrays, keyed by target node name + path.
function tracks(file) {
  const b = readFileSync(file);
  const jl = b.readUInt32LE(12);
  const j = JSON.parse(b.toString("utf8", 20, 20 + jl));
  const binStart = 20 + jl + 8;
  const read = (ai) => {
    const acc = j.accessors[ai], bv = j.bufferViews[acc.bufferView];
    const comps = { SCALAR: 1, VEC3: 3, VEC4: 4 }[acc.type];
    const off = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const out = new Float32Array(acc.count * comps);
    for (let i = 0; i < out.length; i++) out[i] = b.readFloatLE(off + i * 4);
    return { v: out, comps };
  };
  const m = new Map();
  const an = j.animations[0];
  for (const ch of an.channels) {
    const s = an.samplers[ch.sampler];
    m.set(`${j.nodes[ch.target.node].name}.${ch.target.path}`, { t: read(s.input).v, o: read(s.output) });
  }
  return m;
}

const bodies = readdirSync(A).filter((d) => existsSync(join(B, d)));
const rows = {};
for (const body of bodies) {
  for (const f of readdirSync(join(A, body))) {
    const name = f.replace(/\.glb$/, "");
    if (only.length && !only.includes(name)) continue;
    const fb = join(B, body, f);
    if (!existsSync(fb)) continue;
    const ta = tracks(join(A, body, f)), tb = tracks(fb);
    let body_ = 0, last = 0, timeDiff = 0, missing = 0;
    for (const [k, a] of ta) {
      const b = tb.get(k); if (!b) { missing++; continue; }
      const n = Math.min(a.t.length, b.t.length);
      if (a.t.length !== b.t.length) timeDiff = Math.max(timeDiff, Math.abs(a.t.length - b.t.length));
      for (let i = 0; i < n; i++) timeDiff = Math.max(timeDiff, Math.abs(a.t[i] - b.t[i]));
      // Quaternions: the rotation angle between the two keys in degrees
      // (q and -q are the same rotation). Positions: metres in rig units.
      const c = a.o.comps;
      for (let i = 0; i < n; i++) {
        let d;
        if (c === 4) {
          let dot = 0; for (let q = 0; q < 4; q++) dot += a.o.v[i * 4 + q] * b.o.v[i * 4 + q];
          d = 2 * Math.acos(Math.min(1, Math.abs(dot))) * 57.29578;
        } else {
          d = 0; for (let q = 0; q < c; q++) d = Math.max(d, Math.abs(a.o.v[i * c + q] - b.o.v[i * c + q]));
        }
        if (i === n - 1) last = Math.max(last, d); else body_ = Math.max(body_, d);
      }
    }
    const r = rows[name] || (rows[name] = { bodies: 0, maxDiffBeforeLastKey: 0, maxDiffLastKey: 0, maxTimeDiff: 0, missingTracks: 0 });
    r.bodies++; r.maxDiffBeforeLastKey = Math.max(r.maxDiffBeforeLastKey, +body_.toFixed(6));
    r.maxDiffLastKey = Math.max(r.maxDiffLastKey, +last.toFixed(4)); r.maxTimeDiff = Math.max(r.maxTimeDiff, +timeDiff.toFixed(6)); r.missingTracks += missing;
  }
}
for (const [k, v] of Object.entries(rows)) console.log(k.padEnd(14), JSON.stringify(v));
