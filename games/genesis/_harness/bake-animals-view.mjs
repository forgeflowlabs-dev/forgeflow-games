// the look-see of bake-animals.mjs: a small z-buffer renderer, no browser
const COL = { cattle: [[0.35, 0.16, 0.07], [0.5, 0.35, 0.22], [0.08, 0.05, 0.04]], horse: [[0.3, 0.13, 0.05], [0.33, 0.16, 0.07], [0.03, 0.025, 0.02]], sheep: [[0.62, 0.56, 0.46], [0.6, 0.55, 0.45], [0.1, 0.08, 0.07]], goat: [[0.45, 0.35, 0.24], [0.6, 0.55, 0.45], [0.07, 0.05, 0.04]], deer: [[0.33, 0.16, 0.07], [0.6, 0.5, 0.38], [0.06, 0.04, 0.03]], wolf: [[0.3, 0.27, 0.22], [0.6, 0.55, 0.46], [0.05, 0.045, 0.04]], boar: [[0.16, 0.11, 0.07], [0.25, 0.19, 0.13], [0.04, 0.03, 0.025]], chicken: [[0.38, 0.17, 0.06], [0.45, 0.25, 0.1], [0.04, 0.05, 0.04]], bird: [[0.2, 0.13, 0.08], [0.6, 0.5, 0.38], [0.05, 0.04, 0.03]], gull: [[0.5, 0.52, 0.55], [0.85, 0.85, 0.85], [0.03, 0.03, 0.03]], vulture: [[0.14, 0.08, 0.04], [0.4, 0.27, 0.12], [0.04, 0.03, 0.02]] };
const SHOW = { cattle: 2 | 8, sheep: 0, goat: 2 | 8, deer: 1, wolf: 2 | 8, boar: 2, chicken: 2 };
const ALT = { cattle: 4, sheep: 2, goat: 4, deer: 0, wolf: 4 | 16, boar: 4, chicken: 1 };
export function preview(name, o, deflate) {
  const bird = o.rig.bird, CW = 420, CH = 380, SS = 2;
  const cells = [];
  const add = (lod, yaw, pitch, show, fly, zoom = 1) => cells.push({ lod, yaw, pitch, show, fly, zoom });
  const s0 = SHOW[name] ?? 0, s1 = ALT[name] ?? 0;
  add(0, 90, 0, s0, 0); add(0, 38, 12, s0, 0); add(0, 0, 4, s0, 0); add(0, 150, 20, s1, 0); add(1, 90, 0, s0, 0); add(2, 90, 0, s0, 0);
  if (bird) { add(0, 200, 65, s0, 1); add(0, 30, -20, s0, 1); } else { add(0, 60, 15, s0, 0, 3); add(0, 90, 0, s1, 0); }
  const cols = 4, rows = Math.ceil(cells.length / cols), W = CW * cols, H = CH * rows, img = new Uint8Array(W * H * 3).fill(120);
  const L = [0.45, 0.75, 0.48];
  cells.forEach((c, ci) => {
    const m = o.meshes[c.lod], w = CW * SS, h = CH * SS, Z = new Float32Array(w * h).fill(-1e9), F = new Float32Array(w * h * 3).fill(-1);
    const ya = (c.yaw * Math.PI) / 180, pi = (c.pitch * Math.PI) / 180;
    const rot = (p) => { const x = p[0] * Math.cos(ya) - p[2] * Math.sin(ya), z = p[0] * Math.sin(ya) + p[2] * Math.cos(ya); return [x, p[1] * Math.cos(pi) - z * Math.sin(pi), p[1] * Math.sin(pi) + z * Math.cos(pi)]; };
    const hd = o.rig.piv[bird ? 1 : 2], ctr = c.zoom > 1 ? [0, hd[1] - 0.06, hd[2] + 0.12] : bird ? [0, 0.5, 0] : [0, 0.68, 0.12], rc = rot(ctr), sc = (bird ? (c.fly ? 190 : 330) : 190) * SS * c.zoom;
    const q = m.v.map((v) => { const p = rot(v.p); return [w / 2 + (p[0] - rc[0]) * sc, h / 2 - (p[1] - rc[1]) * sc, p[2]]; });
    const col = m.v.map((v) => {
      const [A, B, C] = COL[name]; let a = A;
      const mix = (x, y, t) => x.map((e, k) => e + (y[k] - e) * t);
      if (v.part === 13) { a = mix(a, B, v.belly); a = mix(a, C, v.points); if (!bird && name === 'sheep') a = mix(C, [0.7, 0.64, 0.53], v.z); if (bird && v.z === 3) a = [0.6, 0.05, 0.03]; }
      if (v.part === 3) a = mix(A.map((x) => x * 0.5), C, v.points); if (v.part === 4) a = [0.01, 0.01, 0.01]; if (v.part === 15) a = mix([0.42, 0.34, 0.24], [0.06, 0.05, 0.04], v.points); if (v.part === 11) a = [0.6, 0.45, 0.38];
      return a.map((x) => x * v.ao);
    });
    const vis = (v) => !(v.req && !(v.req & c.show)) && !(bird && ((v.z === 1 && !c.fly) || (v.z === 2 && c.fly)));
    for (let t = 0; t < m.idx.length; t += 3) {
      const [ia, ib, ic] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]]; if (!vis(m.v[ia])) continue;
      const a = q[ia], b = q[ib], d = q[ic], ar = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
      if (Math.abs(ar) < 1e-6 || (!bird && ar > 0)) continue;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], d[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], d[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((b[0] - x) * (d[1] - y) - (b[1] - y) * (d[0] - x)) / ar, v = ((d[0] - x) * (a[1] - y) - (d[1] - y) * (a[0] - x)) / ar, k = 1 - u - v;
        if (u < 0 || v < 0 || k < 0) continue;
        const z = a[2] * u + b[2] * v + d[2] * k, i = y * w + x; if (z <= Z[i]) continue; Z[i] = z;
        const n = [0, 1, 2].map((e) => m.v[ia].n[e] * u + m.v[ib].n[e] * v + m.v[ic].n[e] * k), nl = Math.hypot(...n) || 1;
        const lam = Math.abs(0) + Math.max(0, (n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / nl), am = 0.3 + 0.2 * (n[1] / nl);
        for (let e = 0; e < 3; e++) F[i * 3 + e] = (col[ia][e] * u + col[ib][e] * v + col[ic][e] * k) * (lam * 1.5 + am);
      }
    }
    const ox = (ci % cols) * CW, oy = Math.floor(ci / cols) * CH;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) for (let e = 0; e < 3; e++) { let s = 0; for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const f = F[((y * SS + j) * w + x * SS + i) * 3 + e]; s += f < 0 ? [0.25, 0.27, 0.22][e] : f; } img[((oy + y) * W + ox + x) * 3 + e] = Math.min(255, 255 * Math.pow(Math.min(1, s / (SS * SS)), 1 / 2.2)); }
  });
  const raw = Buffer.alloc((W * 3 + 1) * H); for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; Buffer.from(img.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1); }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([l, b, e]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', deflate(raw)), ch('IEND', Buffer.alloc(0))]);
}
