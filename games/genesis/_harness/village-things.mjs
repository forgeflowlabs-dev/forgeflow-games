// The village things (stage 1 TOWN, item 7): 22 models by others (CC BY 4.0, credited on the credits page) made into one mesh
// file and one 4096 sheet (two pictures: colour with baked shade, and normal + roughness) for src/render/life/things.ts.
//
//   node _harness/village-things.mjs --stores=/home/user --work=<scratch folder> --basisu=<encoder of fetch-surfaces.mjs>
//
// Reads single files of the asset stores with `git show` (read only). Needs python3 with numpy and Pillow. Writes only
// src/render/life/things/village.mesh and src/render/gen/scans/things.scan (the pack format of scanpack.ts) and prints a table.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier } from 'meshoptimizer';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const STORES = arg('stores', '/home/user'), WORK = resolve(arg('work', '/tmp/village-things')), BASISU = arg('basisu', 'basisu');
if (WORK.startsWith(resolve(ROOT, '../..'))) throw new Error('the work folder must not lie inside the repository');
mkdirSync(join(WORK, 'src'), { recursive: true });

// id, store, path, size in metres: [axis, metres] of the finished thing, cell size on the sheet, [near, far] triangles, options
// (up: 'z' stands a lying model up, sink: metres set into the ground, skip: names of parts left out, tint)
const T = [
  ['barrel', '-2', 'props/old-barrel-3a4355', ['y', 0.95], 512, [700, 245], {}],
  ['rowboat', '-2', 'vehicles/rowboat-496e72', ['max', 4.2], 1024, [1400, 220], {}],
  ['cart', '-3', 'buildings/medieval-wooden-cart-c4ee19', ['max', 3.4], 1024, [1500, 245], {}],
  ['well', '-3', 'buildings/medieval-well-a418c9', ['y', 3.1], 512, [1500, 245], {}],
  ['campfire', '-4', 'props/campfire-1f6834', ['max', 1.7], 512, [1500, 220], {}],
  ['jar', '-2', 'props/ancient-clay-pot-d43e8a', ['y', 0.72], 512, [620, 110], {}],
  ['sack', '-2', 'props/sack-model-and-texture-6096e5', ['y', 0.72], 512, [620, 110], {}],
  ['basket', '-3', 'props/vintage-basket-low-a0cb29', ['max', 0.55], 512, [560, 110], {}],
  ['bucket', '', 'props/old-wooden-bucket-7649d4', ['y', 0.36], 512, [520, 220], {}],
  ['boulder', '-2', 'nature/realistic-boulder-620936', ['max', 1.5], 512, [620, 110], { sink: 0.18 }],
  ['mossrock', '-2', 'nature/mossy-rock-pack-30bc3e', ['max', 2.6], 512, [900, 160], { sink: 0.1 }],
  ['log', '-2', 'nature/log-001-lp-fc7c6c', ['max', 2.4], 512, [240, 90], { tint: [1, 0.9, 0.76] }],
  ['stump', '-6', 'nature/wooden-stump-photogrammetry-low-poly-ba9db5', ['y', 0.55], 512, [520, 110], { sink: 0.1 }],
  ['trough', '-3', 'props/wooden-trough-with-stone-stand-lowpoly-673baf', ['max', 1.9], 512, [560, 130], { tint: [0.86, 0.88, 0.92] }],
  ['stall', '', 'props/medieval-stall-4a5a40', ['y', 2.5], 1024, [1500, 245], {}],
  ['jetty', '', 'buildings/rustic-wooden-dock-a2d3be', ['max', 9], 1024, [1500, 245], { tint: [0.72, 0.68, 0.62] }],
  ['plough', '-2', 'vehicles/medieval-plough-cd6921', ['max', 2.7], 512, [1400, 220], { tint: [0.84, 0.8, 0.76] }],
  ['anvil', '-3', 'props/anvil-acd8d4', ['max', 0.62], 512, [420, 90], {}],
  ['bellows', '-3', 'props/bellows-3fa624', ['max', 1.1], 512, [700, 245], {}],
  ['shield', '-6', 'props/nordic-shield-a9d087', ['max', 0.9], 512, [520, 80], {}],
  ['drum', '-3', 'props/tribal-drum-free-8d2f57', ['y', 0.8], 512, [600, 110], {}],
  ['spear', '-7', 'props/tribal-spear-game-ready-9fad84', ['max', 2.0], 512, [420, 60], {}],
];

function glb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a glb');
  let o = 12, json = null, bin = null;
  while (o < buf.length) { const n = buf.readUInt32LE(o), t = buf.readUInt32LE(o + 4), b = buf.subarray(o + 8, o + 8 + n); if (t === 0x4e4f534a) json = JSON.parse(b.toString()); else if (t === 0x004e4942) bin = b; o += 8 + n; }
  return { json, bin };
}
const COMP = { 5120: [Int8Array, 1, 127], 5121: [Uint8Array, 1, 255], 5122: [Int16Array, 2, 32767], 5123: [Uint16Array, 2, 65535], 5125: [Uint32Array, 4, 1], 5126: [Float32Array, 4, 1] };
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function accessor(g, i) {
  const a = g.json.accessors[i], v = g.json.bufferViews[a.bufferView], [C, sz, mx] = COMP[a.componentType], k = N[a.type];
  const stride = v.byteStride || sz * k, base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Float64Array(a.count * k), dv = new DataView(g.bin.buffer, g.bin.byteOffset);
  const rd = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
  for (let e = 0; e < a.count; e++) for (let c = 0; c < k; c++) { const x = dv[rd](base + e * stride + c * sz, true); out[e * k + c] = a.normalized ? x / mx : x; }
  void C;
  return out;
}
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function local(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}

await MeshoptSimplifier.ready;
const cells = [], meshes = [], credits = [];
for (const [id, store, path, size, cell, tris, opt] of T) {
  const name = path.split('/').pop(), file = join(WORK, 'src', `${id}.glb`), repo = `${STORES}/forgeflow-open-assets${store}`;
  const show = (p) => execFileSync('git', ['-c', 'gc.auto=0', '-c', 'maintenance.auto=false', '-C', repo, 'show', `HEAD:${p}`], { maxBuffer: 1 << 28 });
  if (!existsSync(file)) { writeFileSync(file, show(`${path}/${name}.glb`)); writeFileSync(join(WORK, 'src', `${id}.json`), show(`${path}/record.json`)); }
  credits.push({ id, record: JSON.parse(readFileSync(join(WORK, 'src', `${id}.json`), 'utf8')) });
  const g = glb(readFileSync(file));
  if (g.json.extensionsRequired?.some((e) => /draco|meshopt/i.test(e))) throw new Error(`${id}: ${g.json.extensionsRequired}`);
  const P = [], NR = [], UV = [], M = [], I = [];
  const walk = (ni, m) => {
    const n = g.json.nodes[ni], w = mul(m, local(n));
    if (n.mesh !== undefined && !(opt.skip ?? []).includes(n.name)) for (const pr of g.json.meshes[n.mesh].primitives) {
      if ((pr.mode ?? 4) !== 4) continue;
      const p = accessor(g, pr.attributes.POSITION), nn = pr.attributes.NORMAL !== undefined ? accessor(g, pr.attributes.NORMAL) : null;
      const uv = pr.attributes.TEXCOORD_0 !== undefined ? accessor(g, pr.attributes.TEXCOORD_0) : new Float64Array((p.length / 3) * 2).fill(0.5), b = P.length / 3;
      const det = w[0] * (w[5] * w[10] - w[6] * w[9]) - w[4] * (w[1] * w[10] - w[2] * w[9]) + w[8] * (w[1] * w[6] - w[2] * w[5]);
      for (let v = 0; v < p.length; v += 3) {
        const [x, y, z] = [p[v], p[v + 1], p[v + 2]];
        P.push(w[0] * x + w[4] * y + w[8] * z + w[12], w[1] * x + w[5] * y + w[9] * z + w[13], w[2] * x + w[6] * y + w[10] * z + w[14]);
        const q = nn ? [nn[v], nn[v + 1], nn[v + 2]] : [0, 1, 0];
        const X = w[0] * q[0] + w[4] * q[1] + w[8] * q[2], Y = w[1] * q[0] + w[5] * q[1] + w[9] * q[2], Z = w[2] * q[0] + w[6] * q[1] + w[10] * q[2], l = Math.hypot(X, Y, Z) || 1;
        NR.push(X / l, Y / l, Z / l); UV.push(uv[(v / 3) * 2], uv[(v / 3) * 2 + 1]); M.push(pr.material ?? 0);
      }
      const ix = pr.indices !== undefined ? accessor(g, pr.indices) : Float64Array.from({ length: p.length / 3 }, (_, k) => k);
      for (let k = 0; k < ix.length; k += 3) I.push(b + ix[k], b + ix[k + (det < 0 ? 2 : 1)], b + ix[k + (det < 0 ? 1 : 2)]);
    }
    for (const c of n.children ?? []) walk(c, w);
  };
  for (const r of g.json.scenes[g.json.scene ?? 0].nodes) walk(r, ID);
  // the longest side of a lying thing along Z; its foot on the ground, its middle over the origin; real size
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let v = 0; v < P.length; v++) { lo[v % 3] = Math.min(lo[v % 3], P[v]); hi[v % 3] = Math.max(hi[v % 3], P[v]); }
  const d = hi.map((h, k) => h - lo[k]), s = size[1] / (size[0] === 'y' ? d[1] : Math.max(...d)), turn = d[0] > d[2] * 1.05;
  for (let v = 0; v < P.length; v += 3) {
    const x = (P[v] - (lo[0] + hi[0]) / 2) * s, y = (P[v + 1] - lo[1]) * s - (opt.sink ?? 0), z = (P[v + 2] - (lo[2] + hi[2]) / 2) * s;
    P[v] = turn ? z : x; P[v + 1] = y; P[v + 2] = turn ? -x : z;
    if (turn) { const nx = NR[v]; NR[v] = NR[v + 2]; NR[v + 2] = -nx; }
  }
  // its materials' pictures, each a cell of the sheet; a picture that repeats over the thing is laid `rep` times into it
  const mats = [...new Set(I.map((v) => M[v]))].sort((a, b) => a - b), rep = new Map(), off = new Map();
  const area = new Map(mats.map((m) => [m, 0]));
  for (let t = 0; t < I.length; t += 3) {
    const m = M[I[t]], us = [0, 1, 2].map((k) => UV[I[t + k] * 2]), vs = [0, 1, 2].map((k) => UV[I[t + k] * 2 + 1]);
    const r = rep.get(m) ?? [1e9, 1e9, -1e9, -1e9];
    rep.set(m, [Math.min(r[0], ...us), Math.min(r[1], ...vs), Math.max(r[2], ...us), Math.max(r[3], ...vs)]);
    const a = [0, 1, 2].map((k) => P[I[t] * 3 + k]), b = [0, 1, 2].map((k) => P[I[t + 1] * 3 + k] - a[k]), c = [0, 1, 2].map((k) => P[I[t + 2] * 3 + k] - a[k]);
    area.set(m, area.get(m) + Math.hypot(b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]));
  }
  const big = Math.max(...area.values());
  const img = (tex) => { if (!tex) return null; const t = g.json.textures[tex.index], src = t.source ?? t.extensions?.EXT_texture_webp?.source, im = g.json.images[src], v = g.json.bufferViews[im.bufferView]; const f = join(WORK, 'src', `${id}-${src}.img`); writeFileSync(f, g.bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)); return f; };
  for (const m of mats) {
    const mt = g.json.materials?.[m] ?? {}, pb = mt.pbrMetallicRoughness ?? {}, sg = mt.extensions?.KHR_materials_pbrSpecularGlossiness, r = rep.get(m);
    const u0 = Math.floor(r[0] + 1e-4), v0 = Math.floor(r[1] + 1e-4), nu = Math.max(1, Math.ceil(r[2] - u0 - 1e-3)), nv = Math.max(1, Math.ceil(r[3] - v0 - 1e-3));
    off.set(m, cells.length);
    cells.push({ id: `${id}/${mt.name ?? m}`, px: area.get(m) < big * 0.22 && mats.length > 1 ? Math.max(256, cell / 2) : cell, u0, v0, nu: Math.min(nu, 6), nv: Math.min(nv, 6),
      col: img(pb.baseColorTexture ?? sg?.diffuseTexture), fac: (pb.baseColorFactor ?? sg?.diffuseFactor ?? [1, 1, 1, 1]), nrm: img(mt.normalTexture), rgh: img(pb.metallicRoughnessTexture), rf: pb.roughnessFactor ?? 0.9, ao: img(mt.occlusionTexture), tint: opt.tint ?? [1, 1, 1], alpha: mt.alphaMode ?? 'OPAQUE' });
  }
  // fewer triangles: near and far
  const pos = new Float32Array(P), att = new Float32Array((P.length / 3) * 5), all = new Uint32Array(I);
  for (let v = 0; v < P.length / 3; v++) { att[v * 5] = NR[v * 3]; att[v * 5 + 1] = NR[v * 3 + 1]; att[v * 5 + 2] = NR[v * 3 + 2]; att[v * 5 + 3] = UV[v * 2]; att[v * 5 + 4] = UV[v * 2 + 1]; }
  const points = (ix, n) => {
    const cum = []; let sum = 0;
    for (let t = 0; t < ix.length; t += 3) { const q = [0, 1, 2].map((k) => ix[t + k] * 3), u = [0, 1, 2].map((k) => P[q[1] + k] - P[q[0] + k]), w = [0, 1, 2].map((k) => P[q[2] + k] - P[q[0] + k]); sum += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]); cum.push(sum); }
    // (six numbers a point: the place, where on its picture, and which picture)
    const o = new Float32Array(n * 6), at = (v, k) => (k < 3 ? P[v * 3 + k] : k < 5 ? UV[v * 2 + k - 3] * size[1] * 0.6 : M[v] * size[1]); let t = 0;
    for (let i = 0; i < n; i++) { const g = ((i + 0.5) / n) * sum; while (t < cum.length - 1 && cum[t] < g) t++; let a = (i * 0.754877) % 1, b = (i * 0.569840) % 1; if (a + b > 1) { a = 1 - a; b = 1 - b; } for (let k = 0; k < 6; k++) o[i * 6 + k] = at(ix[t * 3], k) * (1 - a - b) + at(ix[t * 3 + 1], k) * a + at(ix[t * 3 + 2], k) * b; }
    return o;
  };
  // (corners at one place as one: the seams of the picture no longer hold the shape open)
  const spot = new Map(), welded = all.map((v) => { const k = `${Math.round(P[v * 3] * 2000)},${Math.round(P[v * 3 + 1] * 2000)},${Math.round(P[v * 3 + 2] * 2000)}`; const q = spot.get(k); if (q !== undefined) return q; spot.set(k, v); return v; });
  const whole = points(all, 1500);
  const oneWay = (a, b) => { let s = 0; for (let i = 0; i < a.length; i += 6) { let m = 1e9; for (let j = 0; j < b.length; j += 6) { let d = 0; for (let k = 0; k < 6; k++) d += (a[i + k] - b[j + k]) ** 2; if (d < m) m = d; } s += Math.sqrt(m); } return s / (a.length / 6); };
  const apart = (ix) => { const p = points(ix, 1500); return oneWay(whole, p) + oneWay(p, whole); };
  const cut = (want, err) => {
    if (all.length / 3 <= want) return all;
    // (the gentlest way that reaches the number, never nothing)
    const tries = [() => MeshoptSimplifier.simplifyWithAttributes(all, pos, 3, att, 5, [0.35, 0.35, 0.35, 0.6, 0.6], null, want * 3, err),
      () => MeshoptSimplifier.simplifyWithAttributes(all, pos, 3, att, 5, [0.1, 0.1, 0.1, 0.25, 0.25], null, want * 3, 1),
      () => MeshoptSimplifier.simplifyWithAttributes(all, pos, 3, att, 5, [0.1, 0.1, 0.1, 0.25, 0.25], null, want * 3, 0.3, ['Prune']),
      () => MeshoptSimplifier.simplifyWithAttributes(all, pos, 3, att, 5, [0.02, 0.02, 0.02, 0.02, 0.02], null, want * 3, 1, ['Permissive']),
      () => MeshoptSimplifier.simplifyWithAttributes(all, pos, 3, att, 5, [0.3, 0.3, 0.3, 0.1, 0.1], null, want * 3, 1, ['Permissive', 'Prune']),
      () => MeshoptSimplifier.simplify(welded, pos, 3, want * 3, 1),
      () => MeshoptSimplifier.simplify(welded, pos, 3, want * 3, 1, ['Prune']),
      ...[0.02, 0.05, 0.1, 0.2, 0.4].map((e) => () => MeshoptSimplifier.simplifySloppy(all, pos, 3, null, want * 3, e))];
    // the one nearest to the whole thing's shape (points over both surfaces, each to the nearest of the other)
    let ix = null, best = 1e9;
    for (const t of tries) {
      const [r] = t(), n = r.length / 3;
      if (n < want * 0.3 || n > want * 1.02) continue;
      const e = apart(r);
      if (e < best) { best = e; ix = r; }
    }
    if (!ix) throw new Error(`${id}: no mesh of ${want} triangles`);
    return ix;
  };
  const lods = [cut(tris[0], 0.06), cut(tris[1], 0.25)].map((ix) => {
    const map = new Map(), p = [], n = [], uv = [], c = [], i = [];
    for (const v of ix) { let k = map.get(v); if (k === undefined) { map.set(v, (k = map.size)); p.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); n.push(NR[v * 3], NR[v * 3 + 1], NR[v * 3 + 2]); uv.push(UV[v * 2], UV[v * 2 + 1]); c.push(off.get(M[v])); } i.push(k); }
    return { p, n, uv, c, i };
  });
  meshes.push({ id, lods, size: d.map((q) => +(q * s).toFixed(2)) });
  console.log(id.padEnd(9), String(I.length / 3).padStart(6), '->', lods.map((l) => l.i.length / 3).join(' / '), 'mats', mats.length, 'size', d.map((q) => (q * s).toFixed(2)).join('x'), 'rep', mats.map((m) => { const c = cells[off.get(m)]; return `${c.nu}x${c.nv}${c.alpha !== 'OPAQUE' ? c.alpha[0] : ''}`; }).join(' '));
}
// lay the cells on the sheet (largest first, in squares)
const SHEET = 4096, order = cells.map((_, i) => i).sort((a, b) => cells[b].px - cells[a].px || a - b);
const used = new Uint8Array(256);
for (const i of order) {
  const n = cells[i].px / 256; let ok = false;
  for (let y = 0; y + n <= 16 && !ok; y += n) for (let x = 0; x + n <= 16 && !ok; x += n) {
    let free = true;
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) if (used[(y + b) * 16 + x + a]) free = false;
    if (!free) continue;
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) used[(y + b) * 16 + x + a] = 1;
    cells[i].x = x * 256; cells[i].y = y * 256; ok = true;
  }
  if (!ok) throw new Error('the sheet is full');
}
writeFileSync(join(WORK, 'cells.json'), JSON.stringify({ sheet: SHEET, cells }));
writeFileSync(join(WORK, 'credits.json'), JSON.stringify(credits, null, 1));
execFileSync('python3', [join(ROOT, '_harness/village-things-sheet.py'), WORK], { stdio: 'inherit' });

// the mesh file: 'GVT1', u32 length of the JSON index, the JSON, then per level of each thing: positions i16x3 (mm / 1), normals i8x3 + pad, uv u16x2, indices u16
const out = [], index = [];
let at = 0;
const push = (ta) => { const b = Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength), pad = Buffer.alloc((4 - (b.length % 4)) % 4); out.push(b, pad); const a = at; at += b.length + pad.length; return a; };
for (const m of meshes) {
  const e = { id: m.id, size: m.size, lods: [] };
  for (const l of m.lods) {
    const nv = l.p.length / 3, p = new Int16Array(l.p.map((v) => Math.round(v * 1000))), n = new Int8Array(nv * 4), uv = new Uint16Array(nv * 2);
    for (let v = 0; v < nv; v++) {
      for (let k = 0; k < 3; k++) n[v * 4 + k] = Math.round(l.n[v * 3 + k] * 127);
      const c = cells[l.c[v]], pad = 3 / SHEET, w = c.px / SHEET;
      const u = Math.max(0, Math.min(1, (l.uv[v * 2] - c.u0) / c.nu)), q = Math.max(0, Math.min(1, (l.uv[v * 2 + 1] - c.v0) / c.nv));
      uv[v * 2] = Math.round((c.x / SHEET + pad + u * (w - 2 * pad)) * 65535); uv[v * 2 + 1] = Math.round((c.y / SHEET + pad + q * (w - 2 * pad)) * 65535);
    }
    e.lods.push({ nv, ni: l.i.length, p: push(p), n: push(n), uv: push(uv), i: push(new Uint16Array(l.i)) });
  }
  index.push(e);
}
let js = Buffer.from(JSON.stringify(index)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
const head = Buffer.alloc(8); head.write('GVT1'); head.writeUInt32LE(js.length, 4);
const DIR = join(ROOT, 'src/render/life/things'); mkdirSync(DIR, { recursive: true });
writeFileSync(join(DIR, 'village.mesh'), Buffer.concat([head, js, ...out]));
// the sheet: two pictures in one pack
const layers = [], body = []; let b0 = 0;
for (const [id, q, lin] of [['colour', 150, []], ['normal', 170, ['-linear']]]) {
  const k = join(WORK, `${id}.ktx2`);
  execFileSync(BASISU, ['-ktx2', '-mipmap', '-q', String(q), '-comp_level', '2', ...lin, join(WORK, `${id}.png`), '-output_file', k], { stdio: 'ignore' });
  const d = readFileSync(k); layers.push({ id, tile: [1, 1], at: b0, len: d.length }); body.push(d); b0 += d.length;
}
const bd = Buffer.concat(body); for (let i = 0; i < bd.length; i++) bd[i] ^= (i * 131 + 89 + (i >> 8) * 17) & 255;
const ix = Buffer.from(JSON.stringify({ group: 'things', size: [SHEET, SHEET], layers })), h2 = Buffer.alloc(8); h2.write('GSC1'); h2.writeUInt32LE(ix.length, 4);
writeFileSync(join(ROOT, 'src/render/gen/scans/things.scan'), Buffer.concat([h2, ix, bd]));
console.log('mesh', (Buffer.concat(out).length / 1e3).toFixed(0), 'kB; sheet', (bd.length / 1e6).toFixed(2), 'MB', layers.map((l) => `${l.id} ${(l.len / 1e6).toFixed(2)}`).join(', '));
