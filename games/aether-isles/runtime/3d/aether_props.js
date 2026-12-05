/**
 * FFG runtime - 3d/aether_props.js  (ES module)
 * Builds the STATIC part of the Aether Isles board as a handful of merged, vertex-coloured meshes instead of ~1000
 * separate ones: the hex prisms + floating rock undersides, every tree / sheep / wheat bunch / kiln / crystal on every
 * isle, the skyport docks and the number-token discs. The look is the same procedural low-poly biome props the game
 * always had (painted top-down biome art as the isle surface + 3D props that pop out of it) - only the draw-call count
 * changed: a board that cost ~1040 meshes now costs ~20 draw calls.
 *
 * Props are scattered with a seeded RNG per isle, so the same board seed always looks the same (online clients agree).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const SCALE = 3.0, TOPY = 0.7, TOK_R = 0.95, TOK_CLEAR = 1.5;
export const RES_TOP = { lumber: 0x3e8a5a, brick: 0xa8623e, wool: 0x4f9e8c, grain: 0xc7a24e, ore: 0x6a4fa0, aether: 0x3a4a68 };
const SIDE_TINT = { lumber: 0x3f6a45, brick: 0x8a5238, wool: 0x4a7c70, grain: 0x9a8040, ore: 0x4f4272, aether: 0x2f4260 };
const TOKEN_NUMS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
export const pipsOf = (n) => (n ? 6 - Math.abs(7 - n) : 0);

export function rngOf(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ------------------------------ bake: collect meshes into merge buckets ------------------------------ */
const MATS = {};
export function M(color, bucket) { const k = color + "|" + (bucket || "solid"); if (!MATS[k]) { const m = new THREE.MeshStandardMaterial({ color }); m.userData.bucket = bucket || "solid"; MATS[k] = m; } return MATS[k]; }
export class Bake {
  constructor() { this.b = { solid: [], crystalV: [], crystalC: [], glow: [] }; }
  add(bucket, geo, color, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix); if (g.hasAttribute("uv")) g.deleteAttribute("uv"); if (g.hasAttribute("uv1")) g.deleteAttribute("uv1");
    if (!g.hasAttribute("color")) {   // geometries that already carry per-face colours (the isle body) keep them
      const n = g.getAttribute("position").count, col = new Float32Array(n * 3), c = color.isColor ? color : new THREE.Color(color);
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    if (g.hasAttribute("normal") === false) g.computeVertexNormals();
    this.b[bucket].push(g);
  }
  /** bake a throw-away Object3D (meshes with M() materials) under an offset matrix */
  addObj(obj, offset) {
    obj.updateMatrixWorld(true);
    obj.traverse((m) => { if (!m.isMesh) return; const mx = new THREE.Matrix4().multiplyMatrices(offset, m.matrixWorld); this.add((m.material.userData && m.material.userData.bucket) || "solid", m.geometry, m.material.color, mx); });
  }
  /** final meshes, one per non-empty bucket (stored in a Group) */
  build(shadows) {
    const grp = new THREE.Group();
    const mats = {
      solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02, flatShading: true }),
      crystalV: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x7a3cd0, emissiveIntensity: 0.55, roughness: 0.12, metalness: 0.25, flatShading: true, transparent: true, opacity: 0.86 }),
      crystalC: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x2fb8d8, emissiveIntensity: 0.6, roughness: 0.12, metalness: 0.25, flatShading: true, transparent: true, opacity: 0.86 }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    };
    for (const k of Object.keys(this.b)) {
      if (!this.b[k].length) continue; const geo = mergeGeometries(this.b[k], false); if (!geo) continue;
      const m = new THREE.Mesh(geo, mats[k]); m.name = "merged-" + k; if (k === "solid") { m.castShadow = !!shadows; m.receiveShadow = true; } grp.add(m);
    }
    return grp;
  }
  triCount() { let n = 0; for (const k in this.b) for (const g of this.b[k]) n += g.getAttribute("position").count / 3; return n | 0; }
}

/* ------------------------------ biome props (ported from the original renderer, seeded) ------------------------------ */
let _rndScatter = null;
function scatter(n, r0, avoidCorners) {
  const rnd = _rndScatter;
  const out = []; const lo = Math.min(TOK_CLEAR, r0 - 0.15);
  for (let i = 0, guard = 0; i < n && guard < 80; guard++) {
    const a = rnd() * 6.2832, d = lo + rnd() * Math.max(0.12, r0 - lo);
    if (avoidCorners && d > 1.75) { const m = ((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3); if (Math.min(m, Math.PI / 3 - m) < 0.2) continue; }   // keep the corner posts (settlement spots) clear
    out.push([Math.cos(a) * d, Math.sin(a) * d]); i++;
  }
  return out;
}
function crystalCluster(rnd, color, coreColor, bucket) {
  const g = new THREE.Group(), n = 5 + (rnd() * 3 | 0);
  const shell = M(color, bucket), core = M(coreColor, "glow");
  for (let i = 0; i < n; i++) {
    const h = 0.6 + rnd() * 1.5, r = 0.13 + rnd() * 0.16, c = new THREE.Group();
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.015, r, h, 6), shell); sh.position.y = h / 2; c.add(sh);
    const co = new THREE.Mesh(new THREE.CylinderGeometry(0.006, r * 0.4, h * 0.82, 6), core); co.position.y = h * 0.42; c.add(co);
    const a = rnd() * 6.28, d = rnd() * 0.42; c.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); c.rotation.set((rnd() - 0.5) * 0.55, rnd() * 6, (rnd() - 0.5) * 0.55); g.add(c);
  }
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), M(0x2a2438)); rock.position.y = -0.12; rock.scale.y = 0.45; g.add(rock);
  return g;
}
function grassTuft(rnd, x, z) { const t = new THREE.Group(); for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.15 + rnd() * 0.13, 3), M(0x5aa04a)); b.position.set((rnd() - 0.5) * 0.12, 0.08, (rnd() - 0.5) * 0.12); b.rotation.z = (rnd() - 0.5) * 0.45; t.add(b); } t.position.set(x, TOPY, z); return t; }
function makeSheep() {
  const g = new THREE.Group(), woolM = M(0xf0ece2), dark = M(0x33302e), leg = M(0x2a2724);
  for (const [x, y, z, s] of [[0, 0.32, 0, 0.3], [0.18, 0.34, 0.05, 0.22], [-0.16, 0.34, -0.04, 0.22], [0.04, 0.42, 0.13, 0.18], [0.02, 0.4, -0.13, 0.18]]) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), woolM); b.position.set(x, y, z); g.add(b); }
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 7, 6), dark); head.position.set(0.33, 0.36, 0); head.scale.set(1, 1.2, 0.85); g.add(head);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 5, 4), dark); e.position.set(0.33, 0.46, 0.08 * s); e.scale.set(0.5, 1, 1.4); g.add(e); }
  for (const [x, z] of [[0.14, 0.1], [0.14, -0.1], [-0.14, 0.1], [-0.14, -0.1]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 5), leg); l.position.set(x, 0.13, z); g.add(l); }
  return g;
}
function lanternPost() { const g = new THREE.Group(); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.7, 5), M(0x4a3a2a)); p.position.y = 0.35; g.add(p); const l = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), M(0xffe9a0, "glow")); l.position.y = 0.78; g.add(l); return g; }
export function makeProps(rnd, res, deco) {
  _rndScatter = rnd;
  const g = new THREE.Group();
  if (res === "lumber") {
    const trunk = M(0x5a3d28), leaf = [M(0x2e7d46), M(0x3a8e52), M(0x276a3c)];
    for (const [x, z] of scatter(deco ? 2 : 6, SCALE * 0.72, true)) { const h = 0.9 + rnd() * 0.9, t = new THREE.Group(), lm = leaf[rnd() * 3 | 0]; const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, h * 0.45, 5), trunk); tr.position.y = h * 0.22; t.add(tr); for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.36 - k * 0.09, 0.55, 6), lm); c.position.y = h * 0.45 + k * 0.3; t.add(c); } t.position.set(x, TOPY, z); g.add(t); }
    if (!deco) for (const [x, z] of scatter(8, SCALE * 0.8, true)) g.add(grassTuft(rnd, x, z));
  } else if (res === "ore") {
    for (const [x, z] of scatter(deco ? 1 : 3, SCALE * 0.62, true)) { const c = crystalCluster(rnd, 0xb06cf0, 0xf2d8ff, "crystalV"); c.position.set(x, TOPY, z); c.scale.setScalar(0.8 + rnd() * 0.55); g.add(c); }
    if (!deco) { const rm = M(0x4a4358); for (const [x, z] of scatter(3, SCALE * 0.78, true)) { const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22 + rnd() * 0.14, 0), rm); b.position.set(x, TOPY + 0.1, z); b.rotation.set(rnd() * 6, rnd() * 6, 0); g.add(b); } }
  } else if (res === "grain") {
    const stem = M(0xbfa24a), head = M(0xf2cf5a);
    for (const [x, z] of scatter(deco ? 2 : 7, SCALE * 0.74, true)) { const bunch = new THREE.Group(); for (let k = 0; k < 5; k++) { const h = 0.55 + rnd() * 0.3, st = new THREE.Group(); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, h, 4), stem); s.position.y = h / 2; st.add(s); const hd = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 5), head); hd.position.y = h + 0.11; st.add(hd); st.position.set((rnd() - 0.5) * 0.18, 0, (rnd() - 0.5) * 0.18); st.rotation.z = (rnd() - 0.5) * 0.28; bunch.add(st); } bunch.position.set(x, TOPY, z); g.add(bunch); }
  } else if (res === "wool") {
    for (const [x, z] of scatter(deco ? 1 : 3, SCALE * 0.6, true)) { const s = makeSheep(); s.position.set(x, TOPY, z); s.rotation.y = rnd() * 6; s.scale.setScalar(0.85 + rnd() * 0.3); g.add(s); }
    if (!deco) for (const [x, z] of scatter(5, SCALE * 0.76, true)) g.add(grassTuft(rnd, x, z));
  } else if (res === "brick") {
    const rm = M(0xa8623e), dk = M(0x7a4028);
    for (const [x, z] of scatter(deco ? 1 : 3, SCALE * 0.78, true)) { const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.22, 0.5), rm); shelf.position.set(x, TOPY + 0.11, z); shelf.rotation.y = rnd() * 6; g.add(shelf); const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), dk); b.position.set(x + 0.28, TOPY + 0.2, z + 0.1); b.rotation.set(rnd() * 6, rnd() * 6, 0); g.add(b); }
    const kiln = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.62, 8), dk); body.position.y = 0.31; kiln.add(body); const top = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.3, 8), dk); top.position.y = 0.74; kiln.add(top);
    const ember = new THREE.Mesh(new THREE.CircleGeometry(0.13, 8), M(0xff7a30, "glow")); ember.rotation.x = -0.5; ember.position.set(0, 0.28, 0.34); kiln.add(ember);
    { const ka = rnd() * 6.28, kd = TOK_CLEAR + 0.3; kiln.position.set(Math.cos(ka) * kd, TOPY, Math.sin(ka) * kd); kiln.rotation.y = -ka + Math.PI / 2; } g.add(kiln);
  } else {   // aether (the Rift) - the animated crystal + ring are built separately by the renderer
    const rm = M(0x3a4a68); for (const [x, z] of scatter(5, SCALE * 0.7, true)) { const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.2 + rnd() * 0.18, 0), rm); b.position.set(x, TOPY + 0.12, z); b.rotation.set(rnd() * 6, rnd() * 6, 0); g.add(b); }
    for (const [x, z] of scatter(4, SCALE * 0.78, true)) { const l = lanternPost(); l.position.set(x, TOPY, z); g.add(l); }
  }
  return g;
}

/* ------------------------------ isle body: hex prism + floating rock underside ------------------------------ */
function hexRadiusAt(theta, R) { const ap = R * 0.8660254, m = ((theta % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3); return ap / Math.cos(m - Math.PI / 6); }
/** prism side walls (6 quads) with a lit top edge, and a jagged inverted-cone rock beneath, as flat-shaded coloured triangles */
export function isleBodyGeometry(rnd, res, rockDepth) {
  const R = SCALE, tri = [], cols = [], top = new THREE.Color(SIDE_TINT[res] || 0x3a4556), mid = new THREE.Color(0x3b4658), deep = new THREE.Color(0x1d2433), glowC = new THREE.Color(0x3a3260);
  const push = (a, b, c, col) => { tri.push(a, b, c); cols.push(col, col, col); };
  // walls: top ring radius R at y=TOPY, bottom ring 0.86R at y=-0.7 ; hex corners at k*60deg
  const ringTop = [], ringBot = [];
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; ringTop.push(new THREE.Vector3(Math.cos(a) * R * 0.985, TOPY, Math.sin(a) * R * 0.985)); ringBot.push(new THREE.Vector3(Math.cos(a) * R * 0.88, -0.7, Math.sin(a) * R * 0.88)); }
  for (let k = 0; k < 6; k++) { const k2 = (k + 1) % 6; const c1 = top.clone().lerp(mid, 0.25 + rnd() * 0.15); push(ringTop[k], ringBot[k], ringTop[k2], c1); push(ringTop[k2], ringBot[k], ringBot[k2], c1.clone().multiplyScalar(0.9)); }
  // rock: 12 segments, 4 rings tapering to a tip
  const SEG = 12, depth = rockDepth || 4.2, rings = [{ y: -0.7, f: 0.88 }, { y: -0.7 - depth * 0.28, f: 0.72 }, { y: -0.7 - depth * 0.58, f: 0.46 }, { y: -0.7 - depth * 0.84, f: 0.2 }];
  const pts = rings.map((rg, ri) => { const row = []; for (let s = 0; s < SEG; s++) { const a = (s / SEG) * Math.PI * 2, rad = hexRadiusAt(a, R) * rg.f * (ri === 0 ? 1.0 : (0.9 + rnd() * 0.22)), yy = rg.y + (ri === 0 ? 0 : (rnd() - 0.5) * 0.5); row.push(new THREE.Vector3(Math.cos(a) * rad, yy, Math.sin(a) * rad)); } return row; });
  const tip = new THREE.Vector3((rnd() - 0.5) * 0.4, -0.7 - depth, (rnd() - 0.5) * 0.4);
  for (let ri = 0; ri < pts.length - 1; ri++) for (let s = 0; s < SEG; s++) {
    const s2 = (s + 1) % SEG, t = ri / (pts.length - 1), base = mid.clone().lerp(deep, t), v = 0.82 + rnd() * 0.3;
    const ca = base.clone().multiplyScalar(v); if (rnd() < 0.08) ca.lerp(glowC, 0.7);
    push(pts[ri][s], pts[ri + 1][s], pts[ri][s2], ca); push(pts[ri][s2], pts[ri + 1][s], pts[ri + 1][s2], ca.clone().multiplyScalar(0.92));
  }
  const last = pts[pts.length - 1]; for (let s = 0; s < SEG; s++) push(last[s], tip, last[(s + 1) % SEG], deep.clone().multiplyScalar(0.85 + rnd() * 0.3));
  // the rock top cap (hidden mostly) is skipped: the prism hides it
  const pos = new Float32Array(tri.length * 3), col = new Float32Array(tri.length * 3);
  tri.forEach((v, i) => { pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z; }); cols.forEach((c, i) => { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; });
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}

/* ------------------------------ number token atlas ------------------------------ */
export function makeTokenAtlas() {
  const cell = 128, cols = 4, rows = 3, cv = document.createElement("canvas"); cv.width = cell * cols; cv.height = cell * rows; const c = cv.getContext("2d"), cells = {};
  TOKEN_NUMS.forEach((n, i) => {
    const x = (i % cols) * cell, y = Math.floor(i / cols) * cell, hot = n === 6 || n === 8; cells[n] = { u0: x / cv.width, v0: 1 - (y + cell) / cv.height, u1: (x + cell) / cv.width, v1: 1 - y / cv.height };
    const g = c.createRadialGradient(x + 64, y + 56, 8, x + 64, y + 64, 62); g.addColorStop(0, "#fbf3dc"); g.addColorStop(1, "#dccb9c");
    c.fillStyle = g; c.beginPath(); c.arc(x + 64, y + 64, 61, 0, 7); c.fill(); c.lineWidth = 5; c.strokeStyle = hot ? "#b83a2a" : "#a08a56"; c.stroke(); c.lineWidth = 2; c.strokeStyle = "rgba(120,100,60,.55)"; c.beginPath(); c.arc(x + 64, y + 64, 52, 0, 7); c.stroke();
    c.fillStyle = hot ? "#b02a1c" : "#2a241a"; c.font = "bold 62px Georgia,'Times New Roman',serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(n), x + 64, y + 56);
    const p = pipsOf(n), w = 10, gap = 4, total = p * w + (p - 1) * gap; for (let k = 0; k < p; k++) { c.fillStyle = hot ? "#b02a1c" : "#3a3022"; c.beginPath(); c.arc(x + 64 - total / 2 + w / 2 + k * (w + gap), y + 100, 3.6, 0, 7); c.fill(); }
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; return { tex, cells };
}
function discGeometry(r, cell) {   // a flat disc (CircleGeometry, rotated to lie flat) with UVs inside one atlas cell
  const g = new THREE.CircleGeometry(r, 28); g.rotateX(-Math.PI / 2); const uv = g.getAttribute("uv"), p = g.getAttribute("position");
  for (let i = 0; i < uv.count; i++) { const u = (p.getX(i) / r) * 0.5 + 0.5, v = (-p.getZ(i) / r) * 0.5 + 0.5; uv.setXY(i, cell.u0 + u * (cell.u1 - cell.u0), cell.v0 + v * (cell.v1 - cell.v0)); }
  return g;
}

/* ------------------------------ skyport signs atlas ------------------------------ */
export const PORT_KINDS = ["any", "lumber", "brick", "wool", "grain", "ore"];
export function makePortAtlas(resMeta) {
  const cw = 256, ch = 128, cv = document.createElement("canvas"); cv.width = cw * 3; cv.height = ch * 2; const c = cv.getContext("2d"), cells = {};
  PORT_KINDS.forEach((t, i) => {
    const x = (i % 3) * cw, y = Math.floor(i / 3) * ch; cells[t] = { u0: x / cv.width, v0: 1 - (y + ch) / cv.height, u1: (x + cw) / cv.width, v1: 1 - y / cv.height };
    const g = c.createLinearGradient(x, y, x, y + ch); g.addColorStop(0, "#143650"); g.addColorStop(1, "#0a1a2a"); c.fillStyle = g; c.fillRect(x, y, cw, ch);
    const col = t === "any" ? "#7fe0f5" : resMeta[t].color; c.strokeStyle = col; c.lineWidth = 8; c.strokeRect(x + 5, y + 5, cw - 10, ch - 10);
    c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = t === "any" ? "#c8f2ff" : "#fff"; c.font = "bold 58px 'Segoe UI',sans-serif"; c.fillText(t === "any" ? "3:1" : "2:1", x + cw / 2, y + 44);
    c.font = "bold 30px 'Segoe UI',sans-serif"; c.fillStyle = col; c.fillText(t === "any" ? "ANY" : resMeta[t].short.toUpperCase(), x + cw / 2, y + 94);
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return { tex, cells };
}
function quadGeometry(w, h, cell) { const g = new THREE.PlaneGeometry(w, h); const uv = g.getAttribute("uv"); for (let i = 0; i < uv.count; i++) uv.setXY(i, cell.u0 + uv.getX(i) * (cell.u1 - cell.u0), cell.v0 + uv.getY(i) * (cell.v1 - cell.v0)); return g; }

/* ------------------------------ the whole board ------------------------------ */
/** B = boardFor(seed). Returns {group, hexPos[], tokenMesh, signMesh, stats} - one merged body, one merged token mesh, one merged sign mesh and one top mesh per biome. */
export function buildBoard(B, seed, textures, resMeta, opts) {
  opts = opts || {};
  const group = new THREE.Group(), bake = new THREE.Group(), body = new Bake(), tops = {}, hexPos = [], identity = new THREE.Matrix4();
  const atlas = makeTokenAtlas(), tokenTop = [];
  B.hexes.forEach((h, i) => {
    const rnd = rngOf((seed ^ 0x51ed270b) + i * 7919), res = h.res || "aether", cx = h.cx * SCALE, cz = h.cz * SCALE, off = new THREE.Matrix4().makeTranslation(cx, 0, cz);
    hexPos.push({ x: cx, z: cz });
    body.add("solid", isleBodyGeometry(rnd, res, 3.2 + rnd() * 1.6), new THREE.Color(0xffffff), off);   // vertex colours are already inside the geometry
    const top = new THREE.CircleGeometry(SCALE * 0.985, 6); top.rotateX(-Math.PI / 2); top.translate(cx, TOPY, cz); (tops[res] = tops[res] || []).push(top);
    // thin stone rim ring around the top edge so every isle reads as its own piece
    const rim = new THREE.RingGeometry(SCALE * 0.9, SCALE * 0.985, 6, 1); rim.rotateX(-Math.PI / 2); rim.translate(cx, TOPY + 0.012, cz); body.add("solid", rim, new THREE.Color(res === "aether" ? 0x6a86b0 : 0xcbbd98).multiplyScalar(0.55), identity);
    body.addObj(makeProps(rnd, res, false), off);
    if (h.token) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(TOK_R, TOK_R * 1.02, 0.14, 28), M(0xd9c79a)); cyl.position.y = TOPY + 0.07; body.addObj(cyl, off);
      const d = discGeometry(TOK_R * 0.96, atlas.cells[h.token]); d.translate(cx, TOPY + 0.145, cz); tokenTop.push(d);
    }
  });
  // painted biome tops
  const topMeshes = {};
  for (const res of Object.keys(tops)) {
    const mat = new THREE.MeshStandardMaterial({ map: textures[res], roughness: 0.92 }); const geo = mergeGeometries(tops[res], false);
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.name = "top-" + res; group.add(m); topMeshes[res] = m;
  }
  const bodyGroup = body.build(true); group.add(bodyGroup);
  if (tokenTop.length) { const m = new THREE.Mesh(mergeGeometries(tokenTop, false), new THREE.MeshStandardMaterial({ map: atlas.tex, roughness: 0.55 })); m.name = "tokens"; m.receiveShadow = true; group.add(m); }
  // skyports: dock platform + mast + jetties baked into the body bucket, signs from an atlas
  const pa = makePortAtlas(resMeta), signGeos = [], portInfo = [], dockBake = new Bake();
  B.ports.forEach((p) => {
    const va = B.verts[p.vertices[0]], vb = B.verts[p.vertices[1]], mx = (va.x + vb.x) / 2 * SCALE, mz = (va.z + vb.z) / 2 * SCALE, out = Math.hypot(mx, mz) || 1, ox = mx / out, oz = mz / out, px = mx + ox * 2.3, pz = mz + oz * 2.3;
    const yaw = Math.atan2(ox, oz), pl = new THREE.Group();
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.85, 0.28, 8), M(0x6a5030)); plat.position.y = TOPY - 0.1; pl.add(plat);
    const under = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.1, 8), M(0x2e3848)); under.rotation.x = Math.PI; under.position.y = TOPY - 0.8; pl.add(under);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 2.0, 6), M(0x5a4028)); mast.position.y = TOPY + 1.0; pl.add(mast);
    const flagCol = p.type === "any" ? 0x7fe0f5 : new THREE.Color(resMeta[p.type].color).getHex();
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.03), M(flagCol, "glow")); flag.position.set(0.34, TOPY + 1.85, 0); pl.add(flag);
    for (const k of [-1, 1]) { const crate = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.34), M(0x8a6a3a)); crate.position.set(0.55 * k, TOPY + 0.19, -0.5); crate.rotation.y = 0.4 * k; pl.add(crate); }
    const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), M(0xffe9a0, "glow")); lamp.position.set(-0.6, TOPY + 0.75, 0.4); pl.add(lamp);
    const lp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.6, 5), M(0x4a3a2a)); lp.position.set(-0.6, TOPY + 0.4, 0.4); pl.add(lp);
    // jetties to the two corners this port serves
    for (const v of [va, vb]) { const dx = v.x * SCALE - px, dz = v.z * SCALE - pz, len = Math.hypot(dx, dz), pk = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.34), M(0x7a5a34)); pk.position.set(px + dx / 2 - px, TOPY + 0.02, pz + dz / 2 - pz); pk.position.set(dx / 2, TOPY + 0.04, dz / 2); pk.rotation.y = -Math.atan2(dz, dx); pl.add(pk); }
    dockBake.addObj(pl, new THREE.Matrix4().makeTranslation(px, 0, pz));
    const sg = quadGeometry(2.0, 1.0, pa.cells[p.type]); sg.rotateY(yaw); sg.translate(px, TOPY + 2.55, pz); signGeos.push(sg);
    portInfo.push({ id: p.id, x: px, z: pz, type: p.type });
  });
  group.add(dockBake.build(true));
  if (signGeos.length) { const m = new THREE.Mesh(mergeGeometries(signGeos, false), new THREE.MeshBasicMaterial({ map: pa.tex, side: THREE.DoubleSide, toneMapped: false })); m.name = "port-signs"; group.add(m); }
  return { group, hexPos, portInfo, topMeshes, triCount: body.triCount(), tokenAtlas: atlas };
}

/** a lighter decorative floating isle for the surrounding sky (one top mesh + one merged body) */
export function buildDecoIsle(res, rnd, texture) {
  const g = new THREE.Group(), body = new Bake(), r = res || "aether";
  body.add("solid", isleBodyGeometry(rnd, r, 3.4 + rnd() * 2.4), new THREE.Color(0xffffff), new THREE.Matrix4());
  body.addObj(makeProps(rnd, r, true), new THREE.Matrix4());
  const top = new THREE.CircleGeometry(SCALE * 0.985, 6); top.rotateX(-Math.PI / 2); top.translate(0, TOPY, 0);
  const tm = new THREE.Mesh(top, new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92 })); g.add(tm); g.add(body.build(false)); return g;
}

/** the Rift's spinning crystal + halo ring (animated by the renderer) */
export function buildRiftFx(rnd) {
  const g = new THREE.Group(), ring = new THREE.Mesh(new THREE.TorusGeometry(SCALE * 0.5, 0.1, 8, 28), new THREE.MeshStandardMaterial({ color: 0x7fe0f5, emissive: new THREE.Color(0x4fb0d0), emissiveIntensity: 0.7, roughness: 0.3 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = TOPY + 0.3; g.add(ring);
  const b = new Bake(); b.addObj(crystalCluster(rnd, 0x9fe8ff, 0xffffff, "crystalC"), new THREE.Matrix4().makeTranslation(0, TOPY, 0)); const cl = b.build(false); cl.scale.setScalar(1.05); g.add(cl); g.userData.ring = ring; g.userData.crystal = cl; return g;
}
