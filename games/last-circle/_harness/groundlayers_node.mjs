// groundlayers_node.mjs - the Node half of groundlayers.py (r6 ground, 2026-12-14: "brown ground with cars on it, feet go under it"). NO browser, NO server,
// NO file edited.
//
//   node groundlayers_node.mjs --root <game dir> [--maps ashgrid,isla_viva,deepwood] [--seeds 1,7,1234,42,31337] [--plant <name>] --out groundlayers.json
//
// Imports the UNMODIFIED <root>/runtime/3d/royale/maps.js through world_env.mjs and builds each (map, seed) on desktop MEDIUM. Per build:
//   overlay-walk  EVERY triangle of the town ground ("city:ground": sidewalks, plazas, parcels, lots, compound yards, crop fields, pool decks, lane / court paint)
//                 and of "roads" (the ribbons and parking-lot planes), steep ones included, is sampled at 7 barycentric points AND at the exact extremal points of
//                 (drawn - lattice ground): every lattice node inside it and every crossing of its edges with the lattice lines x = k, z = k, x + z = k (the
//                 ground is piecewise linear on that lattice, so these are where a plane piece departs most from it). NO height window: a sample over dry land
//                 (heightAt >= waterY) is measured wherever it is; one more than 0.6 m off heightAt is counted FAR-OFF (a fail), never dropped.
//                 A sample is skipped only where it is not the top drawn ground (another town-ground / road surface, or an up-facing (ny >= 0.9) structure top /
//                 house floor, lies above it within 0.6 m of heightAt) or inside a solid box.
//                 diff = drawn Y - WALK, WALK = the game's support rule (player.js supportFG) over EVERY live collider: max(heightAt, every top <= heightAt +
//                 STEP_UP 0.55 within 0.3 m of the point; a ramp's top along its slope).
//                 Lead ruling L2 (round 2): the samples are split by what holds the walk up there -
//                   (a) TERRAIN (no collider top raised it): per layer (a city:ground vertex colour; roads one layer) n, p99, max, the share below -0.05 m;
//                   (b) a COLLIDER TOP (the player stands on that object, e.g. within the 0.3 m reach of a 0.475 m log bench): an information row per build with
//                       counts and the worst spots (and the collider), never dropped.
//                 BURIED (heightAt over the drawn Y by > 0.1 mm) and FAR-OFF are counted per layer before the split.
//   same-mesh     EXACT: every pair of triangles of the same mesh whose XZ footprints overlap by more than 1 cm2 is intersected (convex clipping) and the vertical
//                 gap of the two planes over the overlap is taken at its corners (the gap is linear there; a sign change = they cross). A pair closer than
//                 1 cm (0.1 mm left for float32) is a same-mesh overlap: one polygon offset cannot separate them, they z-fight.
//   cars          every KEPT car (map.cars.items), its points computed HERE from assets/props/prop_colliders.json and maps.js carFootprint, independent of the
//                 generator's fit: every TYRE contact (the model's base outline) and the body rect on a 5 x 5 grid (10 / 30 / 50 / 70 / 90 %); sink = the top
//                 drawn ground there (max of heightAt and every town-ground / road surface within 0.6 m over it) - the car's base plane (it.y + tx dx + tz dz).
//                 Also (information) a 9 x 9 body grid.
//   loot          every loot / chest point: its ground ring's height as loot.js surfaceUnder draws it against the top town-ground / road surface at that (x, z).
//   tris          triangles of city:ground and roads; carsDropped = map.cars.dropped.
// --plant (in memory, on the BUILT map; the measurement path unchanged):
//   slab-lift           every city:ground vertex +0.08 m: overlay-walk MUST fail
//   slab-lift-collider  every city:ground vertex 0.5-2.0 m outside a LOW collider (a top 0-0.55 m over the ground: a bench, a kerb box) +0.08 m: overlay-walk (a)
//                       MUST fail (proves the terrain / collider split does not hide a lifted slab beside an object)
//   car-sink            car 0 lowered 0.10 m: cars MUST fail
//   car-float           car 1 raised 0.03 m (its tyres hang): cars MUST fail
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeEnv } from "./world_env.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); const n = process.argv[i + 1]; if (n === undefined || n.startsWith("--")) args[k] = true; else { args[k] = n; i++; } }
}
const ROOT = path.resolve(args.root || path.join(HERE, ".."));
const MAPS = (args.maps || "ashgrid,isla_viva,deepwood").split(",").filter(Boolean);
const SEEDS = (args.seeds || "1,7,1234,42,31337").split(",").filter(Boolean).map(Number);
const PLANT = args.plant || null;
const TIER = args.tier || "medium";
const OUT = args.out;
const PLANTS = ["slab-lift", "slab-lift-collider", "car-sink", "car-float"];
if (PLANT && !PLANTS.includes(PLANT)) { console.error("unknown --plant " + PLANT); process.exit(2); }
const r5 = (v) => (v == null || !Number.isFinite(v) ? v : Math.round(v * 1e5) / 1e5);
const STEP_UP = 0.55, GROW = 0.3, WIN = 0.6, SAME_MESH = 0.01 - 1e-4, BURY = 1e-4, SAME_AREA = 1e-4, OCC_UP = 0.9;
const BARY = [[1 / 3, 1 / 3], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2], [0.05, 0.05], [0.9, 0.05], [0.05, 0.9]];

const E = await makeEnv({ root: ROOT, vendor: args.vendor });
const THREE = E.THREE;
const PROPT = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "props", "prop_colliders.json"), "utf-8"));

// friendly names of the town-ground tints (maps.js buildCityGround + CITY_THEME_TABLES); an unnamed tint is reported by its hex
const NAMES = {
  "#a98f62": "compound yard (packed earth)", "#8d8777": "compound yard (ruin rubble)", "#6d6c68": "compound yard (depot tarmac)", "#9b8660": "crop-field headland",
  "#86a34a": "crop row", "#a9a041": "crop row", "#b3a23d": "crop row", "#8a9a45": "crop row", "#6f9a47": "crop row", "#b6a845": "crop row", "#9db04e": "crop row", "#c1ac45": "crop row",
  "#f2efe6": "pool rim", "#3fa6c4": "pool water", "#58bcd4": "pool water (deep)",
  "#d9dad4": "sidewalk ring", "#c19a6a": "sidewalk ring (boardwalk)", "#9a8f7a": "sidewalk ring (gravel)", "#f2f0e6": "lane / court paint", "#fbf6e8": "lane / court paint", "#d8cfba": "lane / court paint",
};
function eachTri(o, cb) {
  o.updateMatrixWorld(true);
  const g = o.geometry; if (!g || !g.attributes || !g.attributes.position) return;
  const P = g.attributes.position, C = g.attributes.color || null, I = g.index;
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const doRange = (is, ic, M4) => {
    for (let k = is; k + 2 < is + ic; k += 3) {
      const ia = I ? I.getX(k) : k, ib = I ? I.getX(k + 1) : k + 1, ic2 = I ? I.getX(k + 2) : k + 2;
      v[0].fromBufferAttribute(P, ia).applyMatrix4(M4); v[1].fromBufferAttribute(P, ib).applyMatrix4(M4); v[2].fromBufferAttribute(P, ic2).applyMatrix4(M4);
      cb(v[0].x, v[0].y, v[0].z, v[1].x, v[1].y, v[1].z, v[2].x, v[2].y, v[2].z, C ? [C.getX(ia), C.getY(ia), C.getZ(ia)] : null);
    }
  };
  if (o.isBatchedMesh) {
    const M4 = new THREE.Matrix4(), inst = o._instanceInfo || [], geos = o._geometryInfo || [];
    for (let i = 0; i < inst.length; i++) {
      const ii = inst[i]; if (!ii || ii.active === false) continue;
      const gi = geos[ii.geometryIndex]; if (!gi || gi.active === false) continue;
      o.getMatrixAt(i, M4); M4.premultiply(o.matrixWorld);
      if (I) doRange(gi.indexStart, gi.indexCount, M4); else doRange(gi.vertexStart, gi.vertexCount, M4);
    }
  } else doRange(0, I ? I.count : P.count, o.matrixWorld);
}
const pct = (a, q) => (a.length ? a[Math.min(a.length - 1, Math.floor(q * (a.length - 1) + 0.5))] : null);
/** convex polygon P clipped to the triangle (a, b, c) in XZ (Sutherland-Hodgman); any winding of the triangle */
function clipTri(P, ax, az, bx, bz, cx, cz) {
  const s = (bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0 ? 1 : -1;
  const E3 = [[ax, az, bx, bz], [bx, bz, cx, cz], [cx, cz, ax, az]];
  let out = P;
  for (const [px, pz, qx, qz] of E3) {
    if (out.length < 3) return [];
    const inp = out; out = [];
    const side = (x, z) => s * ((qx - px) * (z - pz) - (qz - pz) * (x - px));
    for (let i = 0; i < inp.length; i++) {
      const A = inp[i], B = inp[(i + 1) % inp.length], da = side(A[0], A[1]), db = side(B[0], B[1]);
      if (da >= 0) out.push(A);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
    }
  }
  return out;
}
const area2 = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; } return Math.abs(s) / 2; };

const builds = [];
for (const mapId of MAPS) for (const seed of SEEDS) {
  const t0 = Date.now();
  const mod = await E.importMaps(true);
  const W = E.makeW(seed); W.settings = { graphics: TIER };
  const cw = console.warn; console.warn = () => {};
  let M;
  try { M = await mod.buildMap(W, mapId); } finally { console.warn = cw; }
  const buildMs = Date.now() - t0;
  const H = M.heightAt, wy = M.waterY, SIZE = M.size, HALF = SIZE / 2, LK = mod.LAT_CELLS / SIZE;
  const meshes = { "city:ground": [], roads: [], occ: [] };
  W.group("map").traverse((o) => {
    if (!(o.isMesh || o.isBatchedMesh) || o.isInstancedMesh) return;
    if (o.name === "city:ground") meshes["city:ground"].push(o);
    else if (o.name === "roads") meshes.roads.push(o);
    else if (/^structures:/.test(o.name) || /^houses:/.test(o.name)) meshes.occ.push(o);
  });
  // colliders (every live one with finite bounds: the support rule reads them all), on a 4 m grid; a huge one goes to `big` (tested everywhere)
  const cols = M.colliders.filter((c) => c && !c.dead && Number.isFinite(c.minX) && Number.isFinite(c.maxX) && Number.isFinite(c.minZ) && Number.isFinite(c.maxZ) && Number.isFinite(c.maxY));
  const CS = 4, NG = Math.ceil(SIZE / CS) + 2, cg = new Map(), big = [];
  cols.forEach((c, ci) => {
    const i0 = Math.floor((c.minX - GROW + HALF) / CS), i1 = Math.floor((c.maxX + GROW + HALF) / CS), j0 = Math.floor((c.minZ - GROW + HALF) / CS), j1 = Math.floor((c.maxZ + GROW + HALF) / CS);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4000) { big.push(ci); return; }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * NG + i; let a = cg.get(k); if (!a) cg.set(k, (a = [])); a.push(ci); }
  });
  const colsAt = (x, z) => { const a = cg.get(Math.floor((z + HALF) / CS) * NG + Math.floor((x + HALF) / CS)); return big.length ? (a || []).concat(big) : a || []; };
  const topOf = (c, x, z) => {
    if (c.kind !== "ramp") return c.maxY;
    let f = c.dir === 0 ? (x - c.minX) / Math.max(0.01, c.maxX - c.minX) : c.dir === 1 ? (c.maxX - x) / Math.max(0.01, c.maxX - c.minX) : c.dir === 2 ? (z - c.minZ) / Math.max(0.01, c.maxZ - c.minZ) : (c.maxZ - z) / Math.max(0.01, c.maxZ - c.minZ);
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    return c.minY + (c.maxY - c.minY) * f;
  };
  /** player.js supportFG probed from heightAt: [walk height, the collider that set it or -1] */
  function support(x, z, h) {
    let s = h, by = -1;
    for (const ci of colsAt(x, z)) {
      const c = cols[ci];
      if (x < c.minX - GROW || x > c.maxX + GROW || z < c.minZ - GROW || z > c.maxZ + GROW) continue;
      const top = topOf(c, x, z);
      if (top <= h + STEP_UP && top > s) { s = top; by = ci; }
    }
    return [s, by];
  }
  function insideSolid(x, y, z) {
    for (const ci of colsAt(x, z)) { const c = cols[ci]; if (c.kind === "ramp") continue; if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && y > c.minY + 0.02 && y < c.maxY - 0.02) return true; }
    return false;
  }
  const colName = (ci) => { const c = cols[ci]; return (c.kind || "?") + ":" + (c.prop || c.tag || c.name || "") + " top " + r5(c.maxY); };
  // planted faults (in memory)
  let planted = null;
  if (PLANT === "slab-lift") {
    let n = 0;
    for (const o of meshes["city:ground"]) { const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + 0.08); n += P.count; }
    planted = n ? { vertices: n, lift: 0.08 } : null;
  }
  if (PLANT === "slab-lift-collider") {
    let n = 0;
    const low = (c) => { const h = H((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2); return c.maxY > h && c.maxY <= h + STEP_UP; };
    for (const o of meshes["city:ground"]) {
      o.updateMatrixWorld(true);
      const P = o.geometry.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        let hit = false;
        for (const ci of colsAt(v.x, v.z).concat(colsAt(v.x + 2, v.z), colsAt(v.x - 2, v.z), colsAt(v.x, v.z + 2), colsAt(v.x, v.z - 2))) {
          const c = cols[ci]; if (!low(c)) continue;
          const dx = Math.max(c.minX - v.x, 0, v.x - c.maxX), dz = Math.max(c.minZ - v.z, 0, v.z - c.maxZ), d = Math.hypot(dx, dz);
          if (d >= 0.5 && d <= 2.0 && dx <= 2 && dz <= 2) { hit = true; break; }
        }
        if (hit) { P.setY(i, P.getY(i) + 0.08); n++; }
      }
    }
    planted = n ? { vertices: n, lift: 0.08, near: "low collider, 0.5-2.0 m" } : null;
  }
  const items = (M.cars && M.cars.items) || [];
  if (PLANT === "car-sink" && items.length) { items[0].y -= 0.10; planted = { car: 0, x: items[0].x, z: items[0].z, dy: -0.10 }; }
  if (PLANT === "car-float" && items.length > 1) { items[1].y += 0.03; planted = { car: 1, x: items[1].x, z: items[1].z, dy: 0.03 }; }
  // triangles: every one of the two ground layers (no window, no slope cut), the up-facing structure tops / house floors that can cover them
  const TR = { v: [], mesh: [], lab: [] };
  const toHex = (c) => "#" + new THREE.Color(c[0], c[1], c[2]).getHexString();
  const tris = { "city:ground": 0, roads: 0 };
  let downFacing = 0, steep = 0;
  for (const [mname, list] of Object.entries(meshes)) for (const o of list) {
    eachTri(o, (ax, ay, az, bx, by, bz, cx, cy, cz, col) => {
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
      if (mname !== "occ") tris[mname]++;
      if (!(nl > 1e-12)) return;
      const up = ny / nl;
      if (mname === "occ") { if (up < OCC_UP) return; }
      else { if (up < 0) downFacing++; if (Math.abs(up) < 0.8) steep++; }
      let lab = "occ";
      if (mname === "city:ground") { const hex = col ? toHex(col) : "?"; lab = "city:ground/" + (NAMES[hex] || "parcel / plaza / lot") + " " + hex; }
      else if (mname === "roads") lab = "roads/ribbon + lot planes";
      TR.v.push(ax, ay, az, bx, by, bz, cx, cy, cz); TR.mesh.push(mname); TR.lab.push(lab);
    });
  }
  const NT = TR.mesh.length, V = Float64Array.from(TR.v);
  const GS = 2, GN = Math.ceil(SIZE / GS) + 2, tg = new Map();
  for (let t = 0; t < NT; t++) {
    const o = t * 9, x0 = Math.min(V[o], V[o + 3], V[o + 6]), x1 = Math.max(V[o], V[o + 3], V[o + 6]), z0 = Math.min(V[o + 2], V[o + 5], V[o + 8]), z1 = Math.max(V[o + 2], V[o + 5], V[o + 8]);
    const i0 = Math.floor((x0 + HALF) / GS), i1 = Math.floor((x1 + HALF) / GS), j0 = Math.floor((z0 + HALF) / GS), j1 = Math.floor((z1 + HALF) / GS);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * GN + i; let a = tg.get(k); if (!a) tg.set(k, (a = [])); a.push(t); }
  }
  const yOn = (t, x, z) => {
    const o = t * 9, ax = V[o], az = V[o + 2], bx = V[o + 3], bz = V[o + 5], cx = V[o + 6], cz = V[o + 8];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    return l1 * V[o + 1] + l2 * V[o + 4] + (1 - l1 - l2) * V[o + 7];
  };
  function surfacesAt(x, z) {
    const a = tg.get(Math.floor((z + HALF) / GS) * GN + Math.floor((x + HALF) / GS)), out = [];
    if (!a) return out;
    for (const t of a) {
      const o = t * 9, ax = V[o], az = V[o + 2], bx = V[o + 3], bz = V[o + 5], cx = V[o + 6], cz = V[o + 8];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-12) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-7 || l2 < -1e-7 || l3 < -1e-7) continue;
      out.push([l1 * V[o + 1] + l2 * V[o + 4] + l3 * V[o + 7], t]);
    }
    return out;
  }
  /** the top drawn ground at (x, z): heightAt raised by every town-ground / road surface within 0.6 m over it (maps.js drawnGroundAt's rule) */
  function groundTop(x, z, h) {
    let top = h, onLayer = false;
    for (const [yy, tt] of surfacesAt(x, z)) if (TR.mesh[tt] !== "occ" && yy - h < WIN) { onLayer = true; if (yy > top) top = yy; }
    return [top, onLayer];
  }
  /** the sample points of triangle t: 7 barycentric + every lattice node inside it + every crossing of its edges with a lattice line */
  function samplePts(t) {
    const o = t * 9, P = [];
    for (const [u, w] of BARY) P.push([V[o] + (V[o + 3] - V[o]) * u + (V[o + 6] - V[o]) * w, V[o + 2] + (V[o + 5] - V[o + 2]) * u + (V[o + 8] - V[o + 2]) * w]);
    const L = (x) => (x + HALF) * LK, Wx = (f) => f / LK - HALF;
    const X = [L(V[o]), L(V[o + 3]), L(V[o + 6])], Z = [L(V[o + 2]), L(V[o + 5]), L(V[o + 8])];
    for (let e = 0; e < 3; e++) {
      const px = X[e], pz = Z[e], qx = X[(e + 1) % 3], qz = Z[(e + 1) % 3];
      for (const [a, b] of [[1, 0], [0, 1], [1, 1]]) {
        const vp = a * px + b * pz, vq = a * qx + b * qz;
        for (let k = Math.floor(Math.min(vp, vq)) + 1; k < Math.max(vp, vq); k++) { const s = (k - vp) / (vq - vp); P.push([Wx(px + (qx - px) * s), Wx(pz + (qz - pz) * s)]); }
      }
    }
    const d = (Z[1] - Z[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Z[0] - Z[2]);
    if (Math.abs(d) > 1e-12) for (let i = Math.ceil(Math.min(...X)); i <= Math.floor(Math.max(...X)); i++) for (let j = Math.ceil(Math.min(...Z)); j <= Math.floor(Math.max(...Z)); j++) {
      const l1 = ((Z[1] - Z[2]) * (i - X[2]) + (X[2] - X[1]) * (j - Z[2])) / d, l2 = ((Z[2] - Z[0]) * (i - X[2]) + (X[0] - X[2]) * (j - Z[2])) / d;
      if (l1 > -1e-9 && l2 > -1e-9 && 1 - l1 - l2 > -1e-9) P.push([Wx(i), Wx(j)]);
    }
    return P;
  }
  // overlay-walk
  const S = {};
  const colRow = { n: 0, diffs: [], below5: 0, worst: [], byProp: {} };       // (b): samples whose walk height is a collider top
  let nanPts = 0, wet = 0, nPts = 0;
  for (let t = 0; t < NT; t++) {
    if (TR.mesh[t] === "occ") continue;
    const lab = TR.lab[t];
    const s = S[lab] || (S[lab] = { mesh: TR.mesh[t], tris: 0, n: 0, diffs: [], below5: 0, buried: 0, buriedMax: 0, buriedEx: [], farOff: 0, farEx: [], worst: [], inSolid: 0, covered: 0, lowEx: [], onCollider: 0 });
    s.tris++;
    for (const [x, z] of samplePts(t)) {
      nPts++;
      const h = H(x, z); if (!(h - h === 0)) { nanPts++; continue; }
      if (h < wy) { wet++; continue; }
      const y = yOn(t, x, z);
      if (h > y + BURY) { s.buried++; if (h - y > s.buriedMax) s.buriedMax = h - y; if (s.buriedEx.length < 4) s.buriedEx.push([r5(x), r5(z), r5(y - h)]); continue; }
      if (y - h > WIN) { s.farOff++; if (s.farEx.length < 4) s.farEx.push([r5(x), r5(z), r5(y - h)]); }
      let top = true;
      for (const [yy, tt] of surfacesAt(x, z)) { if (tt === t) continue; if (yy > y + BURY && yy - h <= WIN) { top = false; break; } }
      if (!top) { s.covered++; continue; }
      if (insideSolid(x, y, z)) { s.inSolid++; continue; }
      const [w, by] = support(x, z, h), d = y - w;
      if (by >= 0 && w > h + 1e-6) {                                     // (b) the player stands on an object here
        s.onCollider++;
        colRow.n++; colRow.diffs.push(d);
        const nm = colName(by), bp = colRow.byProp[nm.split(" top")[0]] = (colRow.byProp[nm.split(" top")[0]] || 0) + 1;
        if (d < -0.05) colRow.below5++;
        if (colRow.worst.length < 6 || d < colRow.worst[colRow.worst.length - 1][2]) { colRow.worst.push([r5(x), r5(z), r5(d), lab, nm]); colRow.worst.sort((p, q) => p[2] - q[2]); if (colRow.worst.length > 6) colRow.worst.length = 6; void bp; }
        continue;
      }
      s.n++; s.diffs.push(d);
      if (d < -0.05) { s.below5++; if (s.lowEx.length < 4) s.lowEx.push([r5(x), r5(z), r5(d)]); }
      if (s.worst.length < 5 || d > s.worst[s.worst.length - 1][2]) { s.worst.push([r5(x), r5(z), r5(d)]); s.worst.sort((p, q) => q[2] - p[2]); if (s.worst.length > 5) s.worst.length = 5; }
    }
  }
  const layers = {};
  for (const [lab, s] of Object.entries(S)) {
    s.diffs.sort((a, b) => a - b);
    layers[lab] = { mesh: s.mesh, tris: s.tris, n: s.n, p01: r5(pct(s.diffs, 0.01)), median: r5(pct(s.diffs, 0.5)), p99: r5(pct(s.diffs, 0.99)), max: r5(pct(s.diffs, 1)), min: r5(pct(s.diffs, 0)),
      shareBelow5cm: s.n ? s.below5 / s.n : 0, belowEx: s.lowEx, buried: s.buried, buriedMax: r5(s.buriedMax), buriedEx: s.buriedEx, farOff: s.farOff, farEx: s.farEx, worst: s.worst,
      coveredByOther: s.covered, insideSolid: s.inSolid, onCollider: s.onCollider };
  }
  colRow.diffs.sort((a, b) => a - b);
  const onCollider = { n: colRow.n, below5: colRow.below5, min: r5(pct(colRow.diffs, 0)), p01: r5(pct(colRow.diffs, 0.01)), median: r5(pct(colRow.diffs, 0.5)), max: r5(pct(colRow.diffs, 1)),
    worst: colRow.worst, byCollider: Object.fromEntries(Object.entries(colRow.byProp).sort((a, b) => b[1] - a[1]).slice(0, 8)) };
  // same-mesh: exact pairwise overlap of the triangles of one mesh
  const same = { pairs: 0, area: 0, byLab: {}, ex: [] };
  const stamp = new Int32Array(NT).fill(-1);
  for (let t = 0; t < NT; t++) {
    if (TR.mesh[t] === "occ") continue;
    const o = t * 9, x0 = Math.min(V[o], V[o + 3], V[o + 6]), x1 = Math.max(V[o], V[o + 3], V[o + 6]), z0 = Math.min(V[o + 2], V[o + 5], V[o + 8]), z1 = Math.max(V[o + 2], V[o + 5], V[o + 8]);
    const i0 = Math.floor((x0 + HALF) / GS), i1 = Math.floor((x1 + HALF) / GS), j0 = Math.floor((z0 + HALF) / GS), j1 = Math.floor((z1 + HALF) / GS);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const a = tg.get(j * GN + i); if (!a) continue;
      for (const u of a) {
        if (u <= t || stamp[u] === t || TR.mesh[u] !== TR.mesh[t]) continue;
        stamp[u] = t;
        const q = u * 9;
        if (Math.min(V[q], V[q + 3], V[q + 6]) >= x1 || Math.max(V[q], V[q + 3], V[q + 6]) <= x0 || Math.min(V[q + 2], V[q + 5], V[q + 8]) >= z1 || Math.max(V[q + 2], V[q + 5], V[q + 8]) <= z0) continue;
        const I = clipTri([[V[o], V[o + 2]], [V[o + 3], V[o + 5]], [V[o + 6], V[o + 8]]], V[q], V[q + 2], V[q + 3], V[q + 5], V[q + 6], V[q + 8]);
        if (I.length < 3) continue;
        const ar = area2(I); if (ar <= SAME_AREA) continue;
        let lo = Infinity, hi = -Infinity;
        for (const [x, z] of I) { const dd = yOn(t, x, z) - yOn(u, x, z); if (dd < lo) lo = dd; if (dd > hi) hi = dd; }
        const gap = lo < 0 && hi > 0 ? 0 : Math.min(Math.abs(lo), Math.abs(hi));
        if (gap >= SAME_MESH) continue;
        same.pairs++; same.area += ar;
        const key = TR.lab[t] === TR.lab[u] ? TR.lab[t] : TR.lab[t] + " / " + TR.lab[u];
        same.byLab[key] = (same.byLab[key] || 0) + 1;
        if (same.ex.length < 6) { let cx = 0, cz = 0; for (const [x, z] of I) { cx += x; cz += z; } same.ex.push([r5(cx / I.length), r5(cz / I.length), r5(gap), r5(ar), key]); }
      }
    }
  }
  same.area = r5(same.area);
  // cars: tyre contacts + the body rect on a 5 x 5 grid (and 9 x 9, information)
  const carCols = new Map();
  for (const c of M.colliders) if (c.prop === "car" && !c.dead) carCols.set(c.idx, (carCols.get(c.idx) || 0) + 1);
  const cars = [];
  items.forEach((it, i) => {
    const tab = PROPT.cars && PROPT.cars[it.model];
    if (!tab || !tab.base) { cars.push({ i, model: it.model, noTable: true }); return; }
    const f = mod.carFootprint(tab, it), ry = it.ry || 0, c = Math.cos(ry), sn = Math.sin(ry), sc = it.s || 1;
    const sinkAt = (x, z) => { const h = H(x, z), [top] = groundTop(x, z, h); return top - (it.y + (it.tx || 0) * (x - it.x) + (it.tz || 0) * (z - it.z)); };
    let tlo = Infinity, thi = -Infinity, blo = Infinity, bhi = -Infinity, dlo = Infinity, dhi = -Infinity, atT = null, atB = null;
    for (const [u0, w0] of tab.base) {
      const u = u0 * sc, w = w0 * sc, x = it.x + u * c + w * sn, z = it.z - u * sn + w * c, sk = sinkAt(x, z);
      if (sk < tlo) { tlo = sk; atT = [r5(x), r5(z)]; } if (sk > thi) thi = sk;
    }
    const grid = (N, cb) => { for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { const fa = N === 1 ? 0.5 : 0.1 + 0.8 * a / (N - 1), fb = N === 1 ? 0.5 : 0.1 + 0.8 * b / (N - 1); const u = -f.hx + 2 * f.hx * fa, w = -f.hz + 2 * f.hz * fb; cb(f.x + u * f.c + w * f.sn, f.z - u * f.sn + w * f.c); } };
    grid(5, (x, z) => { const sk = sinkAt(x, z); if (sk < blo) { blo = sk; atB = [r5(x), r5(z)]; } if (sk > bhi) bhi = sk; });
    grid(9, (x, z) => { const sk = sinkAt(x, z); if (sk < dlo) dlo = sk; if (sk > dhi) dhi = sk; });
    cars.push({ i, set: it.cset || "?", model: it.model, x: r5(it.x), z: r5(it.z), tilt: r5(Math.atan(Math.hypot(it.tx || 0, it.tz || 0)) * 180 / Math.PI),
      tyreMin: r5(tlo), tyreMax: r5(thi), bodyMin: r5(blo), bodyMax: r5(bhi), dense9Min: r5(dlo), dense9Max: r5(dhi), atTyreMin: atT, atBodyMin: atB, nTyres: tab.base.length, colliders: carCols.get(i) || 0 });
  });
  // loot rings
  const loot = { n: 0, under: 0, ex: [], minClear: null };
  for (const p of M.lootPoints || []) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.y)) continue;
    const h = H(p.x, p.z); if (!(h - h === 0)) continue;
    let floor = h, onBox = false;
    for (const ci of colsAt(p.x, p.z)) { const c = cols[ci]; if (c.kind !== "box" || p.x < c.minX || p.x > c.maxX || p.z < c.minZ || p.z > c.maxZ) continue; if (c.maxY <= p.y + 0.05 && c.maxY > floor) { floor = c.maxY; onBox = true; } }
    if (p.y - floor > 0.9) continue;                                             // (loot.js: a point with nothing in reach under it draws no ring)
    const [lt, onLayer] = groundTop(p.x, p.z, h); if (!onLayer) continue;
    const ring = floor + (onBox ? 0.035 : 0.065), clear = ring - lt;
    loot.n++;
    if (loot.minClear === null || clear < loot.minClear) loot.minClear = r5(clear);
    if (clear <= 0) { loot.under++; if (loot.ex.length < 4) loot.ex.push([r5(p.x), r5(p.z), r5(clear)]); }
  }
  builds.push({ map: mapId, seed, tier: TIER, genVersion: M.genVersion, buildMs, planted, tris, downFacing, steep, samplePts: nPts, nanPts, wet, layers, onCollider, same, cars,
    carsDropped: (M.cars && M.cars.dropped) || null, loot });
  console.error("groundlayers_node " + mapId + " s" + seed + ": built " + buildMs + " ms, measured " + (Date.now() - t0 - buildMs) + " ms, tris city:ground " + tris["city:ground"] + " roads " + tris.roads +
    ", samples " + nPts + ", same-mesh pairs " + same.pairs + ", cars " + cars.length + " (dropped " + JSON.stringify(M.cars && M.cars.dropped) + "), loot rings on a layer " + loot.n);
}
const doc = { root: ROOT, plant: PLANT, builds };
if (OUT) fs.writeFileSync(OUT, JSON.stringify(doc)); else console.log(JSON.stringify(doc));
