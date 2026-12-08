/**
 * FFG runtime — 3d/elysium_art.js  (ES module)
 * ALL the art of Elysium Realms is made here, in code (no image files, no licences): painted tile tops (meadow, roads,
 * walled cities, temple plinths), merged 3D props (houses, towers, trees, temples), segment masks (for highlights and
 * field previews), affinity glyphs, and the Guardian / follower figures. Everything is derived from the rules engine's
 * tile data (segments + slots), so a tile can never look different from how it plays.
 *
 * Tile-local coordinates: u,v in [-0.5, 0.5], u -> east, v -> south (N edge is v = -0.5). Rotation is applied by the
 * renderer (a tile is drawn once at rotation 0 and its mesh is turned).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const E = () => window.FFG.sim.ElysiumEngine;
export const AFF_INFO = {
  ember: { name: "Ember", col: "#ff7a3c", num: 0xff7a3c }, tide: { name: "Tide", col: "#37c8ff", num: 0x37c8ff },
  gale: { name: "Gale", col: "#8fe36a", num: 0x8fe36a }, stone: { name: "Stone", col: "#d9c79c", num: 0xd9c79c },
};
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const mixHex = (a, b, f) => { const c = new THREE.Color(a).lerp(new THREE.Color(b), f); return "#" + c.getHexString(); };
const rgba = (hex, a) => { const c = new THREE.Color(hex); return "rgba(" + Math.round(c.r * 255) + "," + Math.round(c.g * 255) + "," + Math.round(c.b * 255) + "," + a + ")"; };

/* ───────────── shape tables (rot 0 unit coordinates; rotated k quarter-turns clockwise) ───────────── */
const EDGE_MID = [[0, -0.5], [0.5, 0], [0, 0.5], [-0.5, 0]];
const CITY1 = { fill: ["M", -.5, -.5, "L", .5, -.5, "L", .5, -.2, "Q", 0, -.04, -.5, -.2, "Z"], wall: [["M", .5, -.2, "Q", 0, -.04, -.5, -.2]] };
const CITYBAND = { fill: ["M", -.5, -.5, "L", .5, -.5, "L", .5, -.2, "Q", .27, -.2, .27, 0, "Q", .27, .2, .5, .2, "L", .5, .5, "L", -.5, .5, "L", -.5, .2, "Q", -.27, .2, -.27, 0, "Q", -.27, -.2, -.5, -.2, "Z"],
  wall: [["M", .5, -.2, "Q", .27, -.2, .27, 0, "Q", .27, .2, .5, .2], ["M", -.5, .2, "Q", -.27, .2, -.27, 0, "Q", -.27, -.2, -.5, -.2]] };
const CITYADJ = { fill: ["M", -.5, -.5, "L", .5, -.5, "L", .5, .5, "Q", -.2, .2, -.5, -.5, "Z"], wall: [["M", .5, .5, "Q", -.2, .2, -.5, -.5]] };
const CITY3 = { fill: ["M", -.5, -.5, "L", .5, -.5, "L", .5, .5, "Q", 0, 0, -.5, .5, "Z"], wall: [["M", .5, .5, "Q", 0, 0, -.5, .5]] };
const CITY4 = { fill: ["M", -.5, -.5, "L", .5, -.5, "L", .5, .5, "L", -.5, .5, "Z"], wall: [] };
const rotPt = (u, v, k) => { for (let i = 0; i < k; i++) { const t = u; u = -v; v = t; } return [u, v]; };
function cmdPath(cmds, k, S) {   // cmds -> Path2D scaled to S px, rotated k quarter turns
  const p = new Path2D(); const T = (u, v) => { const r = rotPt(u, v, k); return [(r[0] + 0.5) * S, (r[1] + 0.5) * S]; };
  for (let i = 0; i < cmds.length;) {
    const c = cmds[i];
    if (c === "M") { const a = T(cmds[i + 1], cmds[i + 2]); p.moveTo(a[0], a[1]); i += 3; }
    else if (c === "L") { const a = T(cmds[i + 1], cmds[i + 2]); p.lineTo(a[0], a[1]); i += 3; }
    else if (c === "Q") { const c1 = T(cmds[i + 1], cmds[i + 2]), a = T(cmds[i + 3], cmds[i + 4]); p.quadraticCurveTo(c1[0], c1[1], a[0], a[1]); i += 5; }
    else if (c === "Z") { p.closePath(); i++; } else i++;
  }
  return p;
}
function cmdPoints(cmds, k) {   // sample the same commands into unit-space points (for walls)
  const out = []; let cur = null;
  for (let i = 0; i < cmds.length;) {
    const c = cmds[i];
    if (c === "M" || c === "L") { cur = [cmds[i + 1], cmds[i + 2]]; out.push(rotPt(cur[0], cur[1], k)); i += 3; }
    else if (c === "Q") { const c1 = [cmds[i + 1], cmds[i + 2]], e = [cmds[i + 3], cmds[i + 4]]; for (let t = 1; t <= 10; t++) { const q = t / 10, a = (1 - q) * (1 - q), b = 2 * (1 - q) * q, d = q * q; out.push(rotPt(a * cur[0] + b * c1[0] + d * e[0], a * cur[1] + b * c1[1] + d * e[1], k)); } cur = e; i += 5; } else i++;
  }
  return out;
}
/** the city shape of one city segment: {fill: cmds, wall: [cmds], k} */
function citySpec(seg) {
  const sides = [...new Set(seg.slots.map((p) => (p / 3) | 0))].sort();
  if (sides.length === 1) return Object.assign({ k: sides[0] }, CITY1);
  if (sides.length === 2) { if ((sides[1] - sides[0]) === 2) return Object.assign({ k: sides[0] % 2 }, CITYBAND); const adj = sides[1] - sides[0] === 1 ? sides[0] : 3; return Object.assign({ k: adj }, CITYADJ); }
  if (sides.length === 3) { const m = [0, 1, 2, 3].find((x) => sides.indexOf(x) < 0); return Object.assign({ k: (m - 2 + 4) % 4 }, CITY3); }
  return Object.assign({ k: 0 }, CITY4);
}
function roadSpec(seg) {   // [{cmds}] polyline/curve of one road segment; sides list
  const sides = [...new Set(seg.slots.map((p) => (p / 3) | 0))];
  const a = EDGE_MID[sides[0]];
  if (sides.length === 1) return ["M", a[0], a[1], "L", 0, 0];
  const b = EDGE_MID[sides[1]];
  if (Math.abs(sides[0] - sides[1]) === 2) return ["M", a[0], a[1], "L", b[0], b[1]];
  return ["M", a[0], a[1], "Q", 0, 0, b[0], b[1]];
}
function slotPoly(p) {
  const s = (p / 3) | 0, k = p % 3, t0 = k / 3, t1 = (k + 1) / 3, pt = (t) => (s === 0 ? [-0.5 + t, -0.5] : s === 1 ? [0.5, -0.5 + t] : s === 2 ? [0.5 - t, 0.5] : [-0.5, 0.5 - t]);
  return [[0, 0], pt(t0), pt(t1)];
}
const slotPos = (p) => { const q = slotPoly(p); return [(q[1][0] + q[2][0]) / 2, (q[1][1] + q[2][1]) / 2]; };
export { slotPos };

const _maskCache = {};
/** alpha mask (white shape on transparent) for one segment of an archetype at rotation 0; canvas size px */
export function segMask(archId, segIdx, size) {
  const key = archId + ":" + segIdx + ":" + size; if (_maskCache[key]) return _maskCache[key];
  const A = E().ARCH[archId], seg = A.segs[segIdx], S = size, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d", { willReadFrequently: true });
  const drawCities = (mode) => { for (const sg of A.segs) if (sg.type === "c") { const sp = citySpec(sg); const p = cmdPath(sp.fill, sp.k, S); if (mode === "cut") { g.fill(p); } } };
  g.fillStyle = "#fff"; g.strokeStyle = "#fff";
  if (seg.type === "c") { const sp = citySpec(seg); g.fill(cmdPath(sp.fill, sp.k, S)); }
  else if (seg.type === "r") { g.lineWidth = S * 0.2; g.lineCap = "round"; g.lineJoin = "round"; g.stroke(cmdPath(roadSpec(seg), 0, S)); }
  else if (seg.type === "t") { g.beginPath(); g.arc(S / 2, S / 2, S * 0.24, 0, 7); g.fill(); }
  else {
    for (const p of seg.slots) { const q = slotPoly(p); g.beginPath(); q.forEach((pt, i) => { const x = (pt[0] + 0.5) * S, y = (pt[1] + 0.5) * S; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.fill(); }
    g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000"; g.strokeStyle = "#000"; drawCities("cut");
    g.lineWidth = S * 0.2; g.lineCap = "round"; for (const sg of A.segs) if (sg.type === "r") g.stroke(cmdPath(roadSpec(sg), 0, S));
    if (A.temple) { g.beginPath(); g.arc(S / 2, S / 2, S * 0.24, 0, 7); g.fill(); }
    g.globalCompositeOperation = "source-over";
  }
  _maskCache[key] = c; return c;
}
function maskData(archId, segIdx) { const c = segMask(archId, segIdx, 48), d = c.getContext("2d").getImageData(0, 0, 48, 48).data; return (u, v) => { const x = Math.max(0, Math.min(47, Math.floor((u + 0.5) * 48))), y = Math.max(0, Math.min(47, Math.floor((v + 0.5) * 48))); return d[(y * 48 + x) * 4 + 3] > 128; }; }
/** the point (unit coords) where a marker for this segment sits: nearest masked pixel to the centroid of the region */
const _anchor = {};
export function segAnchor(archId, segIdx) {
  const key = archId + ":" + segIdx; if (_anchor[key]) return _anchor[key];
  const A = E().ARCH[archId], seg = A.segs[segIdx];
  const c = segMask(archId, segIdx, 48), d = c.getContext("2d").getImageData(0, 0, 48, 48).data; let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) if (d[(y * 48 + x) * 4 + 3] > 128) { sx += x; sy += y; n++; }
  let out = [0, 0];
  if (n) {
    sx /= n; sy /= n; let best = 1e9, bx = sx, by = sy;
    for (let y = 2; y < 46; y++) for (let x = 2; x < 46; x++) if (d[(y * 48 + x) * 4 + 3] > 128) { // prefer pixels with a filled neighbourhood
      let full = 1; for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (d[((y + dy) * 48 + x + dx) * 4 + 3] <= 128) full = 0;
      const dd = (x - sx) * (x - sx) + (y - sy) * (y - sy) + (full ? 0 : 60); if (dd < best) { best = dd; bx = x; by = y; }
    }
    out = [bx / 48 - 0.5 + 0.5 / 48, by / 48 - 0.5 + 0.5 / 48];
  }
  _anchor[key] = out; return out;
}
export function overlayTexture(archId, segIdx) {
  const key = "tex:" + archId + ":" + segIdx; if (_maskCache[key]) return _maskCache[key];
  const t = new THREE.CanvasTexture(segMask(archId, segIdx, 128)); t.anisotropy = 4; _maskCache[key] = t; return t;
}

/* ───────────── painted tile tops ───────────── */
const _paint = {};
export function paintTile(archId, pen, th, S) {
  S = S || 384; const key = archId + ":" + (pen ? 1 : 0) + ":" + th.name + ":" + S; if (_paint[key]) return _paint[key];
  const A = E().ARCH[archId], rnd = rng(hash(archId) ^ 0x9e3779b9);
  const col = document.createElement("canvas"); col.width = col.height = S; const g = col.getContext("2d", { willReadFrequently: true });
  const bump = document.createElement("canvas"); bump.width = bump.height = S; const b = bump.getContext("2d");
  const F = th.field;
  // meadow
  const grd = g.createLinearGradient(0, 0, S, S); grd.addColorStop(0, F.a); grd.addColorStop(0.5, F.b); grd.addColorStop(1, F.c); g.fillStyle = grd; g.fillRect(0, 0, S, S);
  b.fillStyle = "#808080"; b.fillRect(0, 0, S, S);
  for (let i = 0; i < 26; i++) { g.fillStyle = rgba(rnd() < 0.5 ? F.c : F.b, 0.18); g.beginPath(); g.ellipse(rnd() * S, rnd() * S, 18 + rnd() * 60, 12 + rnd() * 40, rnd() * 3, 0, 7); g.fill(); }
  const img = g.getImageData(0, 0, S, S), d = img.data; for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 20; d[i] += n; d[i + 1] += n * 1.1; d[i + 2] += n * 0.7; } g.putImageData(img, 0, 0);
  for (let i = 0; i < 1100; i++) { const x = rnd() * S, y = rnd() * S, l = 3 + rnd() * 6, a = -1.9 + (rnd() - 0.5) * 0.8; g.strokeStyle = rgba(rnd() < 0.5 ? F.c : mixHex(F.b, "#000000", 0.25), 0.5); g.lineWidth = 1 + rnd(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  for (let i = 0; i < 40; i++) { g.fillStyle = F.flower[(rnd() * F.flower.length) | 0]; g.globalAlpha = 0.8; g.beginPath(); g.arc(rnd() * S, rnd() * S, 1.4 + rnd() * 1.6, 0, 7); g.fill(); } g.globalAlpha = 1;
  for (let i = 0; i < 1600; i++) { b.fillStyle = "rgba(" + (rnd() < 0.5 ? "170,170,170" : "100,100,100") + ",0.22)"; b.fillRect(rnd() * S, rnd() * S, 2, 2); }
  // roads
  const roads = A.segs.filter((s) => s.type === "r"), cities = A.segs.filter((s) => s.type === "c");
  const strokeRoad = (ctx, w, style) => { ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = w; ctx.strokeStyle = style; for (const r of roads) ctx.stroke(cmdPath(roadSpec(r), 0, S)); if (roads.length >= 3) { ctx.fillStyle = style; ctx.beginPath(); ctx.arc(S / 2, S / 2, w * 0.62, 0, 7); ctx.fill(); } };
  strokeRoad(g, S * 0.185, rgba(th.road.edge, 0.55)); strokeRoad(g, S * 0.15, th.road.edge); strokeRoad(g, S * 0.125, th.road.main); strokeRoad(g, S * 0.05, rgba(th.road.light, 0.55));
  for (let i = 0; i < 90 && roads.length; i++) { const x = rnd() * S, y = rnd() * S; { g.fillStyle = rgba(rnd() < 0.5 ? th.road.edge : th.road.light, 0.35); g.beginPath(); g.arc(x, y, 1 + rnd() * 1.4, 0, 7); g.fill(); } }
  strokeRoad(b, S * 0.16, "#5a5a5a");
  // cities
  for (const cs of cities) {
    const sp = citySpec(cs), fill = cmdPath(sp.fill, sp.k, S);
    g.save(); g.shadowColor = "rgba(0,0,0,0.5)"; g.shadowBlur = S * 0.03; g.fillStyle = th.city.floor; g.fill(fill); g.restore();
    g.save(); g.clip(fill);
    g.fillStyle = th.city.floor2; for (let y = 0; y < S; y += 14) for (let x = ((y / 14) % 2) * 9; x < S; x += 18) { if (rnd() < 0.55) g.fillRect(x, y, 17, 13); }
    g.strokeStyle = rgba(th.city.wall, 0.35); g.lineWidth = 1; for (let y = 0; y < S; y += 14) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    g.restore();
    b.save(); b.clip(fill); b.fillStyle = "#9c9c9c"; b.fillRect(0, 0, S, S); b.restore();
    for (const w of sp.wall) { const wp = cmdPath(w, sp.k, S); g.lineCap = "round"; g.lineWidth = S * 0.05; g.strokeStyle = "rgba(0,0,0,0.35)"; g.save(); g.translate(0, S * 0.012); g.stroke(wp); g.restore(); g.lineWidth = S * 0.04; g.strokeStyle = th.city.wall; g.stroke(wp); g.lineWidth = S * 0.018; g.strokeStyle = th.city.top; g.stroke(wp);
      b.lineCap = "round"; b.lineWidth = S * 0.045; b.strokeStyle = "#f0f0f0"; b.stroke(wp); }
    if (pen) {   // pennant shield painted on the city
      const m = maskData(archId, A.segs.indexOf(cs)); let px = 0, py = 0, n = 0; for (let v = -0.45; v < 0.45; v += 0.04) for (let u = -0.45; u < 0.45; u += 0.04) if (m(u, v)) { px += u; py += v; n++; }
      if (n) { px = (px / n + 0.5) * S; py = (py / n + 0.5) * S; g.save(); g.translate(px, py); g.fillStyle = "#1c3f8c"; g.strokeStyle = "#f2c94a"; g.lineWidth = S * 0.012; g.beginPath(); g.moveTo(-S * 0.045, -S * 0.05); g.lineTo(S * 0.045, -S * 0.05); g.lineTo(S * 0.045, S * 0.01); g.quadraticCurveTo(S * 0.045, S * 0.055, 0, S * 0.07); g.quadraticCurveTo(-S * 0.045, S * 0.055, -S * 0.045, S * 0.01); g.closePath(); g.fill(); g.stroke(); g.fillStyle = "#f2c94a"; g.fillRect(-S * 0.008, -S * 0.04, S * 0.016, S * 0.09); g.fillRect(-S * 0.03, -S * 0.012, S * 0.06, S * 0.016); g.restore(); }
    }
  }
  // temple plinth
  if (A.temple) {
    g.save(); g.shadowColor = "rgba(0,0,0,0.45)"; g.shadowBlur = S * 0.03; g.fillStyle = th.city.floor; g.beginPath(); g.arc(S / 2, S / 2, S * 0.27, 0, 7); g.fill(); g.restore();
    g.strokeStyle = th.city.wall; g.lineWidth = S * 0.02; g.beginPath(); g.arc(S / 2, S / 2, S * 0.27, 0, 7); g.stroke();
    g.strokeStyle = rgba(th.city.wall, 0.6); g.lineWidth = 1.5; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.beginPath(); g.moveTo(S / 2 + Math.cos(a) * S * 0.14, S / 2 + Math.sin(a) * S * 0.14); g.lineTo(S / 2 + Math.cos(a) * S * 0.26, S / 2 + Math.sin(a) * S * 0.26); g.stroke(); }
    b.fillStyle = "#b4b4b4"; b.beginPath(); b.arc(S / 2, S / 2, S * 0.27, 0, 7); b.fill();
  }
  // edge-type readability: a coloured notch at the middle of every side (road / city / meadow) so matching is easy to read
  { const st = A.rot[0].sideType, cw = S * 0.34, tk = Math.max(7, S * 0.028);
    for (let w = 0; w < 4; w++) {
      const t = st[w], fill = t === "r" ? th.road.light : t === "c" ? th.city.wall : mixHex(F.c, "#ffffff", 0.18);
      g.save(); g.translate(S / 2, S / 2); g.rotate(w * Math.PI / 2); g.translate(0, -S / 2);
      g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(-cw / 2 - 2, 0, cw + 4, tk + 3); g.fillStyle = fill; g.fillRect(-cw / 2, 1, cw, tk); g.restore();
    } }
  // tile frame (reads as a laid tile)
  g.strokeStyle = "rgba(0,0,0,0.55)"; g.lineWidth = 5; g.strokeRect(2.5, 2.5, S - 5, S - 5); g.strokeStyle = "rgba(255,255,255,0.16)"; g.lineWidth = 2; g.strokeRect(5, 5, S - 10, S - 10);
  const out = { color: col, bump };
  _paint[key] = out; return out;
}

/* ───────────── 3D props (merged, vertex coloured) ───────────── */
const _props = {};
function colorize(geo, color) { const n = geo.attributes.position.count, arr = new Float32Array(n * 3), c = new THREE.Color(color); for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; } geo.setAttribute("color", new THREE.BufferAttribute(arr, 3)); return geo; }
function put(list, geo, color, x, y, z, sx, sy, sz, ry) { geo.scale(sx || 1, sy || 1, sz || 1); if (ry) geo.rotateY(ry); geo.translate(x, y, z); const g2 = geo.index ? geo.toNonIndexed() : geo; if (g2 !== geo) geo.dispose(); g2.deleteAttribute("uv"); colorize(g2, color); list.push(g2); }
const BOX = () => new THREE.BoxGeometry(1, 1, 1), CONE = (s) => new THREE.ConeGeometry(0.5, 1, s || 6), CYL = (s) => new THREE.CylinderGeometry(0.5, 0.5, 1, s || 8), SPH = () => new THREE.SphereGeometry(0.5, 7, 5), DOD = () => new THREE.DodecahedronGeometry(0.5, 0);
export function buildProps(archId, pen, th, T) {
  const key = archId + ":" + (pen ? 1 : 0) + ":" + th.name + ":" + T; if (_props[key]) return _props[key];
  const A = E().ARCH[archId], rnd = rng(hash(archId + "p")), solid = [], glow = [], U = T;
  const mC = A.segs.map((s, i) => maskData(archId, i)), isType = (u, v, ty) => A.segs.some((s, i) => s.type === ty && mC[i](u, v));
  const nearType = (u, v, ty, r) => { for (const [du, dv] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]]) if (isType(u + du, v + dv, ty)) return true; return false; };
  const roofs = th.city.roofs, leaves = th.tree.leaves;
  const tree = (u, v, big) => {
    const s = (big ? 1 : 0.75) * (0.8 + rnd() * 0.5), x = u * T, z = v * T, kind = rnd();
    put(solid, CYL(5), th.tree.trunk, x, 0.17 * s, z, 0.12 * s, 0.34 * s, 0.12 * s);
    const lc = leaves[(rnd() * leaves.length) | 0];
    if (kind < 0.5) for (let k = 0; k < 3; k++) put(solid, CONE(6), lc, x, (0.38 + k * 0.28) * s, z, (0.62 - k * 0.14) * s, 0.5 * s, (0.62 - k * 0.14) * s, rnd() * 3);
    else { put(solid, SPH(), lc, x, 0.62 * s, z, 0.66 * s, 0.6 * s, 0.66 * s); put(solid, SPH(), leaves[(rnd() * leaves.length) | 0], x + 0.12 * s, 0.82 * s, z - 0.06 * s, 0.4 * s, 0.38 * s, 0.4 * s); }
  };
  // fields: trees, bushes, rocks on free ground
  const dens = 0.5;
  for (let v = -0.42; v <= 0.42; v += 0.15) for (let u = -0.42; u <= 0.42; u += 0.15) {
    const uu = u + (rnd() - 0.5) * 0.09, vv = v + (rnd() - 0.5) * 0.09;
    if (Math.abs(uu) > 0.43 || Math.abs(vv) > 0.43) continue;
    if (nearType(uu, vv, "c", 0.1) || nearType(uu, vv, "r", 0.12) || nearType(uu, vv, "t", 0.12)) continue;
    const r = rnd(); if (r > dens + 0.12) continue;
    if (r < dens * 0.62) tree(uu, vv, rnd() < 0.6);
    else if (r < dens * 0.85) put(solid, SPH(), leaves[(rnd() * leaves.length) | 0], uu * T, 0.1, vv * T, 0.34, 0.24, 0.34);
    else put(solid, DOD(), "#8a8a84", uu * T, 0.07, vv * T, 0.22 + rnd() * 0.12, 0.16, 0.2, rnd() * 3);
  }
  // cities: houses, towers along the wall, a keep
  for (let si = 0; si < A.segs.length; si++) {
    const seg = A.segs[si]; if (seg.type !== "c") continue; const sp = citySpec(seg), m = mC[si];
    const inner = (u, v, r) => m(u, v) && m(u + r, v) && m(u - r, v) && m(u, v + r) && m(u, v - r);
    let placed = 0, cx = 0, cz = 0;
    for (let v = -0.46; v <= 0.46; v += 0.12) for (let u = -0.46; u <= 0.46; u += 0.12) {
      const uu = u + (rnd() - 0.5) * 0.05, vv = v + (rnd() - 0.5) * 0.05; if (!inner(uu, vv, 0.065) || rnd() < 0.28) continue;
      const w = (0.085 + rnd() * 0.035) * U, h = (0.1 + rnd() * 0.09) * U, rf = roofs[(rnd() * roofs.length) | 0], ry = (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.2;
      put(solid, BOX(), th.city.stone, uu * T, h / 2, vv * T, w * 1.1, h, w, ry);
      put(solid, CONE(4), rf, uu * T, h + w * 0.34, vv * T, w * 1.45, w * 0.7, w * 1.45, ry + Math.PI / 4);
      if (rnd() < 0.6) put(glow, BOX(), th.windows, uu * T + Math.cos(ry) * w * 0.57, h * 0.55, vv * T - Math.sin(ry) * w * 0.57, 0.05, 0.07, 0.05, ry);
      cx += uu; cz += vv; placed++;
    }
    // wall crenellations + towers
    for (const w of sp.wall) {
      const pts = cmdPoints(w, sp.k);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], ang = Math.atan2(q[1] - p[1], q[0] - p[0]), len = Math.hypot(q[0] - p[0], q[1] - p[1]) * T;
        if (len > 0.001 && i < pts.length - 1) { put(solid, BOX(), th.city.top, (p[0] + q[0]) / 2 * T, 0.2, (p[1] + q[1]) / 2 * T, len * 1.15, 0.38, 0.15, -ang); if (i % 2 === 0) put(solid, BOX(), th.city.top, (p[0] + q[0]) / 2 * T, 0.43, (p[1] + q[1]) / 2 * T, len * 0.55, 0.1, 0.17, -ang); }
      }
      for (const p of [pts[0], pts[pts.length - 1]]) if (Math.abs(p[0]) > 0.48 || Math.abs(p[1]) > 0.48) {
        const tx = p[0] * 0.9 * T, tz = p[1] * 0.9 * T;
        put(solid, CYL(8), th.city.stone, tx, 0.42, tz, 0.5, 0.84, 0.5); put(solid, CYL(8), th.city.top, tx, 0.86, tz, 0.58, 0.1, 0.58); put(solid, CONE(8), roofs[(rnd() * roofs.length) | 0], tx, 1.2, tz, 0.62, 0.62, 0.62);
        put(glow, BOX(), th.windows, tx, 0.55, tz + 0.26, 0.08, 0.14, 0.04);
      }
    }
    if (pen && placed) { const ax = cx / placed * T, az = cz / placed * T; put(solid, CYL(5), "#5a4a38", ax, 0.55, az, 0.05, 1.1, 0.05); put(solid, BOX(), "#1c3f8c", ax + 0.2, 0.92, az, 0.36, 0.26, 0.03); put(solid, BOX(), "#f2c94a", ax + 0.2, 0.92, az, 0.36, 0.05, 0.035); }
  }
  // roads: way-stones and a lantern per road end
  for (const seg of A.segs) if (seg.type === "r") {
    const sides = [...new Set(seg.slots.map((p) => (p / 3) | 0))], e = EDGE_MID[sides[0]], nx = -e[1] * 2, nz = e[0] * 2;
    const ex = e[0] * 0.82, ez = e[1] * 0.82, side = rnd() < 0.5 ? 1 : -1, lx = (ex + nx * 0.16 * side) * T, lz = (ez + nz * 0.16 * side) * T;
    if (Math.abs(lx / T) < 0.46 && Math.abs(lz / T) < 0.46) { put(solid, CYL(5), "#4a4038", lx, 0.32, lz, 0.07, 0.64, 0.07); put(glow, SPH(), th.windows, lx, 0.72, lz, 0.17, 0.17, 0.17); }
  }
  // temple
  if (A.temple) {
    put(solid, CYL(12), th.temple, 0, 0.1, 0, 1.9, 0.2, 1.9); put(solid, CYL(12), th.city.top, 0, 0.23, 0, 1.6, 0.08, 1.6);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; put(solid, CYL(8), th.temple, Math.cos(a) * 0.62, 0.62, Math.sin(a) * 0.62, 0.15, 0.82, 0.15); }
    put(solid, CYL(12), th.city.top, 0, 1.1, 0, 1.55, 0.1, 1.55);
    const dome = new THREE.SphereGeometry(0.5, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2); put(solid, dome, th.roofTemple, 0, 1.14, 0, 1.35, 0.95, 1.35);
    put(solid, CONE(8), th.city.top, 0, 2.12, 0, 0.16, 0.5, 0.16); put(glow, SPH(), "#9ff6ff", 0, 2.46, 0, 0.24, 0.24, 0.24);
  }
  const mk = (list) => (list.length ? mergeGeometries(list, false) : null);
  const out = { solid: mk(solid), glow: mk(glow) }; for (const g of solid.concat(glow)) g.dispose(); _props[key] = out; return out;
}

/* ───────────── affinity glyph discs ───────────── */
const _glyph = {};
export function glyphCanvas(aff, size) {
  size = size || 128; const key = aff + size; if (_glyph[key]) return _glyph[key];
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d"), S = size, col = AFF_INFO[aff].col;
  g.translate(S / 2, S / 2); const R = S * 0.46;
  g.fillStyle = "rgba(10,12,22,0.86)"; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
  g.strokeStyle = col; g.lineWidth = S * 0.06; g.beginPath(); g.arc(0, 0, R * 0.92, 0, 7); g.stroke();
  g.fillStyle = col; g.strokeStyle = col; g.lineWidth = S * 0.06; g.lineCap = "round"; g.lineJoin = "round";
  const u = S * 0.26;
  if (aff === "ember") { g.beginPath(); g.moveTo(0, -u * 1.15); g.bezierCurveTo(u * 1.0, -u * 0.35, u * 0.95, u * 0.95, 0, u * 1.0); g.bezierCurveTo(-u * 0.95, u * 0.95, -u * 0.85, -u * 0.1, -u * 0.25, -u * 0.55); g.bezierCurveTo(-u * 0.2, -u * 0.2, -u * 0.05, -u * 0.25, 0, -u * 1.15); g.fill(); g.fillStyle = "#fff3d0"; g.beginPath(); g.moveTo(0, u * 0.1); g.bezierCurveTo(u * 0.4, u * 0.4, u * 0.3, u * 0.85, 0, u * 0.85); g.bezierCurveTo(-u * 0.3, u * 0.85, -u * 0.35, u * 0.4, 0, u * 0.1); g.fill(); }
  else if (aff === "tide") { g.fillStyle = "transparent"; for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(-u * 1.05, i * u * 0.62); for (let k = 0; k <= 20; k++) { const x = -u * 1.05 + (k / 20) * u * 2.1; g.lineTo(x, i * u * 0.62 + Math.sin(k / 20 * Math.PI * 2.2) * u * 0.28); } g.stroke(); } }
  else if (aff === "gale") { g.beginPath(); for (let k = 0; k <= 40; k++) { const t = k / 40, a = t * Math.PI * 3.2, r = u * (0.12 + t * 0.95); const x = Math.cos(a) * r, y = Math.sin(a) * r; if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); g.beginPath(); g.arc(u * 0.55, -u * 0.55, u * 0.12, 0, 7); g.fill(); }
  else { g.beginPath(); g.moveTo(0, -u * 1.1); g.lineTo(u * 0.95, -u * 0.1); g.lineTo(u * 0.55, u * 1.0); g.lineTo(-u * 0.55, u * 1.0); g.lineTo(-u * 0.95, -u * 0.1); g.closePath(); g.fill(); g.strokeStyle = "rgba(10,12,22,.8)"; g.lineWidth = S * 0.025; g.beginPath(); g.moveTo(0, -u * 1.1); g.lineTo(-u * 0.1, u * 1.0); g.moveTo(-u * 0.95, -u * 0.1); g.lineTo(u * 0.95, -u * 0.1); g.stroke(); }
  _glyph[key] = c; return c;
}

/* ───────────── pieces ───────────── */
/** follower / Guardian body geometry (y up, feet at y=0, ~1 unit tall) — merged lathe + arms + head */
export function meepleGeometry() {
  const prof = [[0, 0], [0.4, 0], [0.42, 0.06], [0.34, 0.2], [0.2, 0.36], [0.17, 0.5], [0.22, 0.56], [0.17, 0.6]].map((p) => new THREE.Vector2(p[0], p[1]));
  const body = new THREE.LatheGeometry(prof, 14), head = new THREE.SphereGeometry(0.2, 12, 9); head.translate(0, 0.78, 0);
  const arms = new THREE.CylinderGeometry(0.075, 0.075, 0.74, 8); arms.rotateZ(Math.PI / 2); arms.translate(0, 0.46, 0);
  const g = mergeGeometries([body.toNonIndexed(), head.toNonIndexed(), arms.toNonIndexed()], false); g.computeVertexNormals(); return g;
}
export function crownGeometry() {   // Guardian: a little 5-point crown on the head
  const parts = [], ring = new THREE.CylinderGeometry(0.2, 0.2, 0.07, 10, 1, true); ring.translate(0, 0.96, 0); parts.push(ring.toNonIndexed());
  for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5, c = new THREE.ConeGeometry(0.05, 0.14, 4); c.translate(Math.cos(a) * 0.18, 1.04, Math.sin(a) * 0.18); parts.push(c.toNonIndexed()); }
  return mergeGeometries(parts, false);
}
