/**
 * royale/surf2k_worker.js - the 2K surface photos of desktop HIGH / ULTRA (surf2k.js), decoded and block-compressed OFF the main thread.
 * One message in = one array layer: { id, kind, url, data, size } -> { id, mips: [Uint8Array] } (BC7 blocks, level 0 = 2048 px down to 1 px) or { id, error }.
 *   kind "wall"  <url> = grey planes stacked: lum, joint mask, nx, ny (4) or lum, nx, ny (3; mask 0) -> RGBA; 2:1 planes are stretched to the square layer
 *   kind "photo" <url> = 3 grey planes: sqrt( linear ratio / 4 ) of R, G, B -> RGB, A = 255; the mip chain averages the RATIO, not its root
 *   kind "tile"  <url> = 4 grey planes of 1024 px, laid 2 x 2 in the layer
 *   kind "up"    data  = an RGBA layer of `size` px (the shipped 512 px array), magnified with the GPU's own bilinear + wrap: it must look exactly as it did
 * Why BC7 here: a 2K RGBA array of 13 layers is 290 MB of GPU memory, BC7 is a quarter of it, and the blocks themselves would be a 40+ MB download.
 * The encoder tries mode 6 (one RGBA line, 16 steps) and, where that misses, mode 5 (one channel on its own + an RGB line, 4 steps each).
 */
const N = 2048;
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64], W2 = [0, 21, 43, 64];
const I4 = new Uint8Array(65), I2 = new Uint8Array(65);            // weight 0..64 -> the nearest index
for (let w = 0; w <= 64; w++) { let b = 0, c = 0; for (let i = 1; i < 16; i++) if (Math.abs(W4[i] - w) < Math.abs(W4[b] - w)) b = i; for (let i = 1; i < 4; i++) if (Math.abs(W2[i] - w) < Math.abs(W2[c] - w)) c = i; I4[w] = b; I2[w] = c; }

const P = new Float64Array(64), mean = new Float64Array(4), cov = new Float64Array(16), ax = new Float64Array(4), E = new Float64Array(8), q = new Int32Array(8), best = new Int32Array(8), idx = new Uint8Array(16), sIdx = new Uint8Array(16);
const out = new Uint32Array(4); let bit = 0;
let KEEP = false;                                           // (the magnified small layers: see keep())
function put(v, n) { const w = bit >> 5, s = bit & 31; out[w] |= v << s; if (s + n > 32) out[w + 1] |= v >>> (32 - s); bit += n; }

/** the principal line of the 16 points of P over the channels in `mask`, its end points (least squares once) in E */
function fitLine(mask, steps) {
  let hi = -1, hv = 0;
  for (let a = 0; a < 4; a++) { let s = 0; for (let i = 0; i < 16; i++) s += P[i * 4 + a]; mean[a] = s / 16; }
  for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) {
    let s = 0;
    if (mask >> a & 1 && mask >> b & 1) for (let i = 0; i < 16; i++) s += (P[i * 4 + a] - mean[a]) * (P[i * 4 + b] - mean[b]);
    cov[a * 4 + b] = cov[b * 4 + a] = s;
    if (a === b && s > hv) { hv = s; hi = a; }
  }
  if (hi < 0) { for (let a = 0; a < 4; a++) E[a] = E[4 + a] = mean[a]; return; }
  for (let a = 0; a < 4; a++) ax[a] = cov[hi * 4 + a];
  for (let k = 0; k < 5; k++) {
    let x0 = 0, x1 = 0, x2 = 0, x3 = 0;
    for (let b = 0; b < 4; b++) { const v = ax[b]; x0 += cov[b] * v; x1 += cov[4 + b] * v; x2 += cov[8 + b] * v; x3 += cov[12 + b] * v; }
    const m = 1 / (Math.sqrt(x0 * x0 + x1 * x1 + x2 * x2 + x3 * x3) || 1);
    ax[0] = x0 * m; ax[1] = x1 * m; ax[2] = x2 * m; ax[3] = x3 * m;
  }
  let lo = 1e9, up = -1e9;
  for (let i = 0; i < 16; i++) { let t = 0; for (let a = 0; a < 4; a++) t += (P[i * 4 + a] - mean[a]) * ax[a]; if (t < lo) lo = t; if (t > up) up = t; }
  for (let a = 0; a < 4; a++) { E[a] = mean[a] + ax[a] * lo; E[4 + a] = mean[a] + ax[a] * up; }
  if (up - lo < 1e-3) return;
  let aa = 0, ab = 0, bb = 0; const sa = [0, 0, 0, 0], sb = [0, 0, 0, 0];
  for (let i = 0; i < 16; i++) {
    let t = 0; for (let a = 0; a < 4; a++) t += (P[i * 4 + a] - mean[a]) * ax[a];
    const w = Math.round((t - lo) / (up - lo) * steps) / steps, u = 1 - w; aa += u * u; ab += u * w; bb += w * w;
    for (let a = 0; a < 4; a++) { sa[a] += u * P[i * 4 + a]; sb[a] += w * P[i * 4 + a]; }
  }
  const det = aa * bb - ab * ab; if (det < 1e-6) return;
  for (let a = 0; a < 4; a++) { if (!(mask >> a & 1)) continue; E[a] = Math.min(255, Math.max(0, (sa[a] * bb - sb[a] * ab) / det)); E[4 + a] = Math.min(255, Math.max(0, (sb[a] * aa - sa[a] * ab) / det)); }
  if (KEEP) keep(mask);
}
/** a weave or a grain with unrelated channels does not fit one line: the fit flattens the weaker channels. Their ends are pulled apart until the block has the
 *  contrast it had (at most x KEEP_MAX): the grain stays as strong as in the shipped texels, a little less exact */
const KEEP_MAX = 5;
function keep(mask) {
  let v = 0; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) v += ax[a] * cov[a * 4 + b] * ax[b];
  for (let a = 0; a < 4; a++) if (mask >> a & 1) {
    const l = ax[a] * ax[a] * v, c = mean[a], u = E[a] - c, w = E[4 + a] - c;
    let k = l > 1e-6 ? Math.min(KEEP_MAX, Math.sqrt(cov[a * 5] / l)) : 1;
    for (const d of [u, w]) if (d) k = Math.min(k, (d > 0 ? 255 - c : -c) / d);        // (never past the range: a clipped end would move the mean)
    if (k <= 1) continue;
    E[a] = c + u * k; E[4 + a] = c + w * k;
  }
}

/** P -> one BC7 block in `out` */
function block() {
  // mode 6: 7 bits + a shared low bit per end point
  fitLine(15, 15);
  let p0 = 0, p1 = 0;
  for (let e = 0; e < 2; e++) {
    let be = 1e18;
    for (let p = 0; p < 2; p++) { let er = 0; for (let a = 0; a < 4; a++) { const v = Math.min(127, Math.max(0, Math.round((E[e * 4 + a] - p) / 2))); const d = v * 2 + p - E[e * 4 + a]; er += d * d; q[a] = v; } if (er < be) { be = er; if (e) p1 = p; else p0 = p; for (let a = 0; a < 4; a++) best[e * 4 + a] = q[a]; } }
  }
  const c0 = best[0] * 2 + p0, c1 = best[1] * 2 + p0, c2 = best[2] * 2 + p0, c3 = best[3] * 2 + p0;
  const d0 = best[4] * 2 + p1 - c0, d1 = best[5] * 2 + p1 - c1, d2 = best[6] * 2 + p1 - c2, d3 = best[7] * 2 + p1 - c3, dd = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
  let e6 = 0; let r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  for (let i = 0; i < 16; i++) {
    const a = P[i * 4] - c0, b = P[i * 4 + 1] - c1, c = P[i * 4 + 2] - c2, d = P[i * 4 + 3] - c3;
    const t = dd > 0 ? (a * d0 + b * d1 + c * d2 + d * d3) / dd : 0, k = I4[t <= 0 ? 0 : t >= 1 ? 64 : Math.round(t * 64)], w = W4[k] / 64; idx[i] = k;
    const x = a - w * d0, y = b - w * d1, z = c - w * d2, u = d - w * d3; r0 += x * x; r1 += y * y; r2 += z * z; r3 += u * u;
  }
  e6 = r0 + r1 + r2 + r3;
  if (e6 > 96) {
    // mode 5: the channel the line misses most goes alone (8 bit ends), the other three on their own line
    let s = 0, m = r0; if (r1 > m) { m = r1; s = 1; } if (r2 > m) { m = r2; s = 2; } if (r3 > m) { m = r3; s = 3; }
    fitLine(15 & ~(1 << s), 3);
    let lo = 255, up = 0; for (let i = 0; i < 16; i++) { const v = P[i * 4 + s]; if (v < lo) lo = v; if (v > up) up = v; }
    const inset = (up - lo) / 24; lo = Math.round(lo + inset); up = Math.round(up - inset);      // (4 steps: the outer ones a little inside the range)
    for (let k = 0; k < 8; k++) { const v = Math.min(127, Math.max(0, Math.round(E[k] * 127 / 255))); q[k] = v; }
    const x7 = (v) => v << 1 | v >> 6; let e5 = 0, ee = 0;
    const o = [0, 0, 0, 0], g = [0, 0, 0, 0]; for (let a = 0; a < 4; a++) if (a !== s) { o[a] = x7(q[a]); g[a] = x7(q[4 + a]) - o[a]; ee += g[a] * g[a]; }
    const J = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
      let t = 0; for (let a = 0; a < 4; a++) if (a !== s) t += (P[i * 4 + a] - o[a]) * g[a];
      t = ee > 0 ? t / ee : 0; const k = I2[t <= 0 ? 0 : t >= 1 ? 64 : Math.round(t * 64)]; J[i] = k;
      for (let a = 0; a < 4; a++) if (a !== s) { const d = P[i * 4 + a] - o[a] - g[a] * W2[k] / 64; e5 += d * d; }
      const v = up > lo ? (P[i * 4 + s] - lo) / (up - lo) : 0, n = I2[v <= 0 ? 0 : v >= 1 ? 64 : Math.round(v * 64)]; sIdx[i] = n;
      const d = P[i * 4 + s] - lo - (up - lo) * W2[n] / 64; e5 += d * d;
    }
    if (e5 < e6 * (KEEP ? 2 : 1)) {                          // (KEEP: two lines keep more of the grain than one, even a little less exact)
      out.fill(0); bit = 0; put(32, 6); put((s + 1) & 3, 2);             // rotation 0 = none (alpha alone), 1 / 2 / 3 = alpha swapped with R / G / B
      const flip = J[0] > 1, fs = sIdx[0] > 1;
      for (let a = 0; a < 3; a++) { const c = a === s ? 3 : a; put(q[(flip ? 4 : 0) + c], 7); put(q[(flip ? 0 : 4) + c], 7); }
      put(fs ? up : lo, 8); put(fs ? lo : up, 8);
      for (let i = 0; i < 16; i++) put(flip ? 3 - J[i] : J[i], i ? 2 : 1);
      for (let i = 0; i < 16; i++) put(fs ? 3 - sIdx[i] : sIdx[i], i ? 2 : 1);
      return e5;
    }
  }
  out.fill(0); bit = 0; put(64, 7);
  const f = idx[0] > 7;
  for (let a = 0; a < 4; a++) { put(best[(f ? 4 : 0) + a], 7); put(best[(f ? 0 : 4) + a], 7); }
  put(f ? p1 : p0, 1); put(f ? p0 : p1, 1);
  for (let i = 0; i < 16; i++) put(f ? 15 - idx[i] : idx[i], i ? 4 : 3);
  return e6;
}
/** a square RGBA image (0..255, any typed array) of s px -> its BC7 blocks */
function encode(px, s) {
  const nb = Math.max(1, s >> 2), r = new Uint32Array(nb * nb * 4);
  for (let by = 0, o = 0; by < nb; by++) for (let bx = 0; bx < nb; bx++, o += 4) {
    for (let y = 0, k = 0; y < 4; y++) { const Y = (by * 4 + y) % s * s; for (let x = 0; x < 4; x++, k += 4) { const i = (Y + (bx * 4 + x) % s) * 4; P[k] = px[i]; P[k + 1] = px[i + 1]; P[k + 2] = px[i + 2]; P[k + 3] = px[i + 3]; } }
    block(); r[o] = out[0]; r[o + 1] = out[1]; r[o + 2] = out[2]; r[o + 3] = out[3];
  }
  return new Uint8Array(r.buffer);
}
/** the next mip level (2 x 2 box); root = the stored value is a square root: the squares are averaged */
function half(px, s, root) {
  const h = s >> 1, r = new Float32Array(h * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { const i = (y * 2 * s + x * 2) * 4, j = i + s * 4, o = (y * h + x) * 4;
    for (let a = 0; a < 4; a++) { const A = px[i + a], B = px[i + 4 + a], C = px[j + a], D = px[j + 4 + a]; r[o + a] = root ? Math.sqrt((A * A + B * B + C * C + D * D) / 4) : (A + B + C + D) / 4; } }
  return r;
}
function chain(px, s, root) { const m = []; for (;;) { m.push(encode(px, s)); if (s === 1) return m; px = half(px, s, root); s >>= 1; } }
/** bilinear + wrap magnification, the sample points a GPU takes */
function grow(px, s, d) {
  const r = new Uint8Array(d * d * 4), k = s / d;
  for (let y = 0; y < d; y++) { const v = (y + 0.5) * k - 0.5, y0 = Math.floor(v), fy = v - y0, a = (y0 + s) % s * s, b = (y0 + 1) % s * s;
    for (let x = 0; x < d; x++) { const u = (x + 0.5) * k - 0.5, x0 = Math.floor(u), fx = u - x0, i = (x0 + s) % s, j = (x0 + 1) % s, o = (y * d + x) * 4;
      for (let c = 0; c < 4; c++) r[o + c] = (px[(a + i) * 4 + c] * (1 - fx) + px[(a + j) * 4 + c] * fx) * (1 - fy) + (px[(b + i) * 4 + c] * (1 - fx) + px[(b + j) * 4 + c] * fx) * fy + 0.5; } }
  return r;
}
/** a 2 x 2 repeat of a level's blocks (s = the level's px, >= 4) */
function quad(b, s) {
  const n = s >> 2, src = new Uint32Array(b.buffer), r = new Uint32Array(n * n * 16);
  for (let y = 0; y < 2 * n; y++) { const row = src.subarray((y % n) * n * 4, ((y % n) + 1) * n * 4); r.set(row, y * 2 * n * 4); r.set(row, (y * 2 + 1) * n * 4); }
  return new Uint8Array(r.buffer);
}
/** grey planes ([Uint8Array], w x h each, h = w or w / 2) -> the layer's mip chain */
function layer(kind, planes, w, h) {
  const px = new Uint8Array(w * w * 4), map = kind === "wall" && planes.length === 3 ? [0, 2, 3] : [0, 1, 2, 3];
  if (kind === "photo") for (let i = 3; i < px.length; i += 4) px[i] = 255;
  planes.forEach((p, k) => {
    const c = map[k];
    if (h === w) for (let i = 0, j = c; i < p.length; i++, j += 4) px[j] = p[i];
    else for (let y = 0; y < w; y++) { const v = (y + 0.5) / 2 - 0.5, y0 = Math.floor(v), f = v - y0, a = (y0 + h) % h * w, b = (y0 + 1) % h * w, o = y * w * 4 + c; for (let x = 0; x < w; x++) px[o + x * 4] = p[a + x] * (1 - f) + p[b + x] * f + 0.5; }
  });
  if (kind !== "tile") return chain(px, w, kind === "photo");
  const m = chain(px, w, false), r = [];
  for (let l = 0, s = w; s >= 4; l++, s >>= 1) r.push(quad(m[l], s));
  r.push(m[m.length - 3], m[m.length - 2], m[m.length - 1]);          // (4, 2 and 1 px: the photo's own last levels, all of them its mean)
  return r;
}
function up(px, s) {
  const m = []; for (let d = N; d > s; d >>= 1) m.push(encode(grow(px, s, d), d));
  KEEP = true; const c = chain(px, s, false); KEEP = false;
  return m.concat(c);
}
async function planesOf(url) {
  const res = await fetch(url); if (!res.ok) throw new Error(url + " " + res.status);
  const bm = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const w = bm.width, n = bm.height / w === 1.5 ? 3 : bm.height / w === 2 ? 4 : Math.round(bm.height / w), h = bm.height / n, r = [];
  const cv = new OffscreenCanvas(w, h), g = cv.getContext("2d", { willReadFrequently: true, alpha: false });
  for (let k = 0; k < n; k++) { g.drawImage(bm, 0, -k * h); const d = g.getImageData(0, 0, w, h).data, p = new Uint8Array(w * h); for (let i = 0, j = 0; i < p.length; i++, j += 4) p[i] = d[j]; r.push(p); }
  bm.close();
  return { planes: r, w, h };
}
if (typeof self !== "undefined" && typeof self.postMessage === "function" && typeof window === "undefined") self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    const t0 = performance.now(); let mips;
    if (m.kind === "up") mips = up(m.data, m.size);
    else { const p = await planesOf(m.url); if (p.w !== (m.kind === "tile" ? N / 2 : N)) throw new Error(m.url + ": " + p.w + " px wide"); mips = layer(m.kind, p.planes, p.w, p.h); }
    self.postMessage({ id: m.id, mips, ms: Math.round(performance.now() - t0) }, mips.map((x) => x.buffer));
  } catch (e) { self.postMessage({ id: m.id, error: String(e && e.message || e) }); }
};
else if (typeof globalThis !== "undefined") globalThis.__surf2k = { layer, up, encode, half, grow };          // (Node: _harness/surf2k_node.mjs)
