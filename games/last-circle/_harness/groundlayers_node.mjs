// groundlayers_node.mjs - the Node half of groundlayers.py (r6 ground, 2026-12-14: "brown ground with cars on it, feet go under it"). NO browser, NO server,
// NO file edited.
//
//   node groundlayers_node.mjs --root <game dir> [--maps ashgrid,isla_viva,deepwood] [--seeds 1,7,1234] [--plant slab-lift|car-sink] --out groundlayers.json
//
// Imports the UNMODIFIED <root>/runtime/3d/royale/maps.js through world_env.mjs and builds each (map, seed) on desktop MEDIUM. Per build:
//   overlay-walk  every upward triangle of the town ground ("city:ground": sidewalks, plazas, parcels, lots, compound yards, crop fields, pool decks, lane / court
//                 paint) and of "roads" (the ribbons and parking-lot planes) gets 4 barycentric samples. A sample counts where it is over dry land (heightAt >=
//                 waterY), within +-0.6 m of heightAt, and is the TOP drawn ground there (no other ground layer, structure top or house floor above it, and not
//                 inside a solid box). diff = drawn Y - WALK, WALK = the game's support rule (player.js supportFG): max(map.heightAt, every box / ramp top <= heightAt
//                 + STEP_UP 0.55 within 0.3 m of the point). Per layer (a city:ground layer = one vertex colour, the roads one layer): n, p99, max, the share
//                 below -0.05 m, BURIED (the terrain heightAt above the drawn Y by > 0.1 mm: the ground covers the overlay) and SAME-MESH (another surface of the
//                 SAME mesh at that (x, z) closer than 1 cm: one polygon offset cannot separate them, they z-fight; 0.1 mm is left for float32 storage).
//   cars          every KEPT car (map.cars.items): its drawn footprint (maps.js carFootprint: the body rect, yaw) sampled 3 x 3 at 10 / 50 / 90 % of each extent;
//                 sink = the top drawn ground there (max of heightAt and every city:ground / roads surface within +-0.6 m) - the car's base plane (it.y + tx dx + tz dz).
//   loot          every loot / chest point (map.lootPoints): its ground ring's height as loot.js surfaceUnder draws it (floor = heightAt raised by a box top at most
//                 0.05 m over the point that contains it; ring at floor + 0.065, on a box + 0.035) against the top city:ground / roads surface at that (x, z).
//   tris          triangles of city:ground and roads (information: the +5 % budget of the fix).
// --plant (in memory, on the BUILT map; the measurement path unchanged):
//   slab-lift  every city:ground vertex +0.08 m: overlay-walk MUST fail
//   car-sink   car 0 lowered 0.10 m: cars MUST fail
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
const SEEDS = (args.seeds || "1,7,1234").split(",").filter(Boolean).map(Number);
const PLANT = args.plant || null;
const TIER = args.tier || "medium";
const OUT = args.out;
if (PLANT && PLANT !== "slab-lift" && PLANT !== "car-sink") { console.error("unknown --plant " + PLANT); process.exit(2); }
const r4 = (v) => (v == null || !Number.isFinite(v) ? v : Math.round(v * 10000) / 10000);
const STEP_UP = 0.55, GROW = 0.3, WIN = 0.6, SAME_MESH = 0.01 - 1e-4, BURY = 1e-4;
const BARY = [[1 / 3, 1 / 3], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2]];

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

const builds = [];
for (const mapId of MAPS) for (const seed of SEEDS) {
  const t0 = Date.now();
  const mod = await E.importMaps(true);
  const W = E.makeW(seed); W.settings = { graphics: TIER };
  const cw = console.warn; console.warn = () => {};
  let M;
  try { M = await mod.buildMap(W, mapId); } finally { console.warn = cw; }
  const buildMs = Date.now() - t0;
  const H = M.heightAt, wy = M.waterY, HALF = M.size / 2;
  const meshes = { "city:ground": [], roads: [], occ: [] };
  W.group("map").traverse((o) => {
    if (!(o.isMesh || o.isBatchedMesh) || o.isInstancedMesh) return;
    if (o.name === "city:ground") meshes["city:ground"].push(o);
    else if (o.name === "roads") meshes.roads.push(o);
    else if (/^structures:/.test(o.name) || o.name === "houses:pieces@all" || o.name === "houses:inside@all") meshes.occ.push(o);
  });
  // planted faults (in memory)
  let planted = null;
  if (PLANT === "slab-lift") {
    let n = 0;
    for (const o of meshes["city:ground"]) { const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + 0.08); n += P.count; }
    planted = n ? { vertices: n, lift: 0.08 } : null;
  }
  const items = (M.cars && M.cars.items) || [];
  if (PLANT === "car-sink" && items.length) { items[0].y -= 0.10; planted = { car: 0, x: items[0].x, z: items[0].z, dy: -0.10 }; }
  // triangles
  const TR = { v: [], mesh: [], lab: [] };
  const toHex = (c) => "#" + new THREE.Color(c[0], c[1], c[2]).getHexString();
  const tris = { "city:ground": 0, roads: 0 };
  for (const [mname, list] of Object.entries(meshes)) for (const o of list) {
    eachTri(o, (ax, ay, az, bx, by, bz, cx, cy, cz, col) => {
      if (mname !== "occ") tris[mname]++;
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz);
      if (!(nl > 1e-9)) return;
      const up = ny / nl;
      if (mname === "occ" ? up < 0.9 : Math.abs(up) < 0.8) return;
      const mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3, mz = (az + bz + cz) / 3, h = H(mx, mz);
      if (!(h - h === 0) || my - h > WIN + 0.2 || my - h < -WIN - 0.2) return;
      let lab = "occ";
      if (mname === "city:ground") { const hex = col ? toHex(col) : "?"; lab = "city:ground/" + (NAMES[hex] || "parcel / plaza / lot") + " " + hex; }
      else if (mname === "roads") lab = "roads/ribbon + lot planes";
      TR.v.push(ax, ay, az, bx, by, bz, cx, cy, cz); TR.mesh.push(mname); TR.lab.push(lab);
    });
  }
  const NT = TR.mesh.length, V = Float64Array.from(TR.v);
  const GS = 2, GN = Math.ceil(M.size / GS) + 2, tg = new Map();
  for (let t = 0; t < NT; t++) {
    const o = t * 9, x0 = Math.min(V[o], V[o + 3], V[o + 6]), x1 = Math.max(V[o], V[o + 3], V[o + 6]), z0 = Math.min(V[o + 2], V[o + 5], V[o + 8]), z1 = Math.max(V[o + 2], V[o + 5], V[o + 8]);
    const i0 = Math.floor((x0 + HALF) / GS), i1 = Math.floor((x1 + HALF) / GS), j0 = Math.floor((z0 + HALF) / GS), j1 = Math.floor((z1 + HALF) / GS);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * GN + i; let a = tg.get(k); if (!a) tg.set(k, (a = [])); a.push(t); }
  }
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
  /** the top GROUND-LAYER surface (city:ground / roads) at (x, z) within the window, or null */
  function layerTop(x, z, h) {
    let top = null;
    for (const [yy, tt] of surfacesAt(x, z)) if (TR.mesh[tt] !== "occ" && yy - h <= WIN && yy - h >= -WIN && (top === null || yy > top)) top = yy;
    return top;
  }
  // colliders: the support rule (player.js supportFG) and solid boxes
  const CS = 4, NG = Math.ceil(M.size / CS) + 2, cg = new Map();
  M.colliders.forEach((c, ci) => {
    if (c.dead || (c.kind !== "box" && c.kind !== "ramp")) return;
    const i0 = Math.floor((c.minX - GROW + HALF) / CS), i1 = Math.floor((c.maxX + GROW + HALF) / CS), j0 = Math.floor((c.minZ - GROW + HALF) / CS), j1 = Math.floor((c.maxZ + GROW + HALF) / CS);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4000) return;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * NG + i; let a = cg.get(k); if (!a) cg.set(k, (a = [])); a.push(ci); }
  });
  const colsAt = (x, z) => cg.get(Math.floor((z + HALF) / CS) * NG + Math.floor((x + HALF) / CS)) || [];
  function support(x, z, h) {
    let s = h;
    for (const ci of colsAt(x, z)) {
      const c = M.colliders[ci];
      if (x < c.minX - GROW || x > c.maxX + GROW || z < c.minZ - GROW || z > c.maxZ + GROW) continue;
      let top;
      if (c.kind === "ramp") { let f = c.dir === 0 ? (x - c.minX) / Math.max(0.01, c.maxX - c.minX) : c.dir === 1 ? (c.maxX - x) / Math.max(0.01, c.maxX - c.minX) : c.dir === 2 ? (z - c.minZ) / Math.max(0.01, c.maxZ - c.minZ) : (c.maxZ - z) / Math.max(0.01, c.maxZ - c.minZ); f = f < 0 ? 0 : f > 1 ? 1 : f; top = c.minY + (c.maxY - c.minY) * f; }
      else top = c.maxY;
      if (top <= h + STEP_UP && top > s) s = top;
    }
    return s;
  }
  /** (diagnostics only) what holds the walk height up at (x, z): the collider whose top support() took */
  function supportBy(x, z, h) {
    const s = support(x, z, h);
    for (const ci of colsAt(x, z)) { const c = M.colliders[ci]; if (x < c.minX - GROW || x > c.maxX + GROW || z < c.minZ - GROW || z > c.maxZ + GROW) continue; if (Math.abs((c.kind === "ramp" ? s : c.maxY) - s) < 1e-6) return (c.kind || "?") + ":" + (c.prop || c.tag || c.name || "") + " inside=" + (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ ? 1 : 0); }
    return "?";
  }
  function insideSolid(x, y, z) {
    for (const ci of colsAt(x, z)) { const c = M.colliders[ci]; if (c.kind !== "box") continue; if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ && y > c.minY + 0.02 && y < c.maxY - 0.02) return true; }
    return false;
  }
  // overlay-walk
  const S = {};
  for (let t = 0; t < NT; t++) {
    if (TR.mesh[t] === "occ") continue;
    const o = t * 9, lab = TR.lab[t];
    const s = S[lab] || (S[lab] = { mesh: TR.mesh[t], n: 0, diffs: [], below5: 0, buried: 0, buriedEx: [], same: 0, sameEx: [], worst: [], inSolid: 0, covered: 0, lowEx: [] });
    for (const [u, w] of BARY) {
      const x = V[o] + (V[o + 3] - V[o]) * u + (V[o + 6] - V[o]) * w, y = V[o + 1] + (V[o + 4] - V[o + 1]) * u + (V[o + 7] - V[o + 1]) * w, z = V[o + 2] + (V[o + 5] - V[o + 2]) * u + (V[o + 8] - V[o + 2]) * w;
      const h = H(x, z); if (!(h - h === 0) || h < wy) continue;
      if (y - h > WIN || y - h < -WIN) continue;
      if (h > y + BURY) { s.buried++; if (s.buriedEx.length < 4) s.buriedEx.push([r4(x), r4(z), r4(y - h)]); continue; }
      let top = true, same = null;
      for (const [yy, tt] of surfacesAt(x, z)) {
        if (tt === t) continue;
        if (yy - h > WIN || yy - h < -WIN) continue;
        if (yy > y + BURY) top = false;
        if (TR.mesh[tt] === TR.mesh[t] && Math.abs(yy - y) < SAME_MESH && (same === null || Math.abs(yy - y) < same)) same = Math.abs(yy - y);
      }
      if (same !== null) { s.same++; if (s.sameEx.length < 4) s.sameEx.push([r4(x), r4(z), r4(same)]); }
      if (!top) { s.covered++; continue; }
      if (insideSolid(x, y, z)) { s.inSolid++; continue; }
      const d = y - support(x, z, h);
      s.n++; s.diffs.push(d); if (d < -0.05) { s.below5++; if (s.lowEx.length < 4) s.lowEx.push([r4(x), r4(z), r4(d), supportBy(x, z, h)]); }
      if (s.worst.length < 40 || d > s.worst[s.worst.length - 1][2]) { s.worst.push([r4(x), r4(z), r4(d)]); s.worst.sort((p, q) => q[2] - p[2]); if (s.worst.length > 5) s.worst.length = 5; }
    }
  }
  const layers = {};
  for (const [lab, s] of Object.entries(S)) {
    s.diffs.sort((a, b) => a - b);
    layers[lab] = { mesh: s.mesh, n: s.n, p01: r4(pct(s.diffs, 0.01)), median: r4(pct(s.diffs, 0.5)), p99: r4(pct(s.diffs, 0.99)), max: r4(pct(s.diffs, 1)), min: r4(pct(s.diffs, 0)),
      shareBelow5cm: s.n ? r4(s.below5 / s.n) : 0, belowEx: s.lowEx, buried: s.buried, buriedEx: s.buriedEx, sameMesh: s.same, sameEx: s.sameEx, worst: s.worst, coveredByOther: s.covered, insideSolid: s.inSolid };
  }
  // cars
  const carCols = new Map();
  for (const c of M.colliders) if (c.prop === "car" && !c.dead) carCols.set(c.idx, (carCols.get(c.idx) || 0) + 1);
  const cars = [];
  items.forEach((it, i) => {
    const tab = PROPT.cars && PROPT.cars[it.model];
    if (!tab) { cars.push({ i, model: it.model, noTable: true }); return; }
    const f = mod.carFootprint(tab, it);
    let lo = Infinity, hi = -Infinity, wLo = null, wHi = null, onLayer = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const u = -f.hx + 2 * f.hx * (0.1 + 0.4 * a), w = -f.hz + 2 * f.hz * (0.1 + 0.4 * b);
      const x = f.x + u * f.c + w * f.sn, z = f.z - u * f.sn + w * f.c;           // (the car frame to the world: local x -> (c, -sn), local z -> (sn, c), as maps.js carBoxes)
      const h = H(x, z), lt = layerTop(x, z, h), top = lt !== null && lt > h ? lt : h;
      if (lt !== null) onLayer++;
      const base = it.y + (it.tx || 0) * (x - it.x) + (it.tz || 0) * (z - it.z), sk = top - base;
      if (sk < lo) { lo = sk; wLo = [r4(x), r4(z)]; } if (sk > hi) { hi = sk; wHi = [r4(x), r4(z)]; }
    }
    cars.push({ i, set: it.cset || "?", model: it.model, x: r4(it.x), z: r4(it.z), onLayer, sinkMin: r4(lo), sinkMax: r4(hi), atMin: wLo, atMax: wHi, colliders: carCols.get(i) || 0 });
  });
  // loot rings
  const loot = { n: 0, under: 0, ex: [], minClear: null };
  for (const p of M.lootPoints || []) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.y)) continue;
    const h = H(p.x, p.z); if (!(h - h === 0)) continue;
    let floor = h, onBox = false;
    for (const ci of colsAt(p.x, p.z)) { const c = M.colliders[ci]; if (c.kind !== "box" || p.x < c.minX || p.x > c.maxX || p.z < c.minZ || p.z > c.maxZ) continue; if (c.maxY <= p.y + 0.05 && c.maxY > floor) { floor = c.maxY; onBox = true; } }
    if (p.y - floor > 0.9) continue;                                             // (loot.js: a point with nothing in reach under it draws no ring)
    const lt = layerTop(p.x, p.z, h); if (lt === null) continue;
    const ring = floor + (onBox ? 0.035 : 0.065), clear = ring - lt;
    loot.n++;
    if (loot.minClear === null || clear < loot.minClear) loot.minClear = r4(clear);
    if (clear <= 0) { loot.under++; if (loot.ex.length < 4) loot.ex.push([r4(p.x), r4(p.z), r4(clear)]); }
  }
  builds.push({ map: mapId, seed, tier: TIER, genVersion: M.genVersion, buildMs, planted, tris, layers, cars, loot });
  console.error("groundlayers_node " + mapId + " s" + seed + ": built " + buildMs + " ms, measured " + (Date.now() - t0 - buildMs) + " ms, tris city:ground " + tris["city:ground"] + " roads " + tris.roads + ", cars " + cars.length + ", loot rings on a layer " + loot.n);
}
const doc = { root: ROOT, plant: PLANT, builds };
if (OUT) fs.writeFileSync(OUT, JSON.stringify(doc)); else console.log(JSON.stringify(doc));
