// cars_node.mjs - the Node half of carscheck.py (r5/cars, owner 2026-12-07: "bring the cars back" - realistic CC-BY cars). NO browser, NO server, NO file edited.
//
//   node cars_node.mjs --root <game dir> [--maps isla_viva,ashgrid,deepwood] [--seeds 1,7] [--plant no-collider|doorway] [--low-build ashgrid:7] --out cars.json
//
// Imports the UNMODIFIED <root>/runtime/3d/royale/maps.js through world_env.mjs (which decodes the car set's meshopt GLB with the game's own decoder) and builds
// each (map, seed). Per build it measures, for every KEPT car (map.cars.items, drawn by cars.js, collided by maps.js carBoxes):
//   cover      every vertex of the car's drawn NEAR model (at the car's own matrix: yaw, ground plane, y) against the LIVE colliders of that car (prop "car",
//              idx = the car's index): the distance outside the nearest of them (0 = inside), xz and y; and how far the boxes reach past the drawn footprint
//   keepout    the horizontal clearance from the car's boxes to: every door (map.doors + every house door), every fence gate (map.fencedAreas), every ramp /
//              stair collider whose height band meets the car's, every collider r5/walls made solid (fences, yard pieces: any overlap = sitting in a fence),
//              every ground portal, every loot / chest point whose band (0.3 m under .. 0.5 m over it) meets the car's boxes; and car-vs-car box overlap
//   nav        NavGrid.bakeTown over a 36 m square round up to 12 cars per build (car 0 always): a path from 2.5 m in front of the car to 2.5 m behind it must
//              exist and never enter the car's boxes (the bots' planner goes AROUND it); the straight line between the two points must cross the boxes
//   loads      every GLB the build asked for and every root-relative fetch (car files: assets/props/cars_cc/*, the toys' car.glb / props/cars/* / palette_car)
//   counts     kept / dropped (by reason) / per set / per model
// --plant (in memory, on the BUILT map, the measurement path unchanged):
//   no-collider  car 0's colliders are killed (dead), as if maps.js had pushed none: cover and nav MUST fail
//   doorway      car 0 (its item and its boxes) is moved to stand on the first house door (centre on the door point): keep-out MUST fail
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeEnv } from "./world_env.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith("--")) { const k = a.slice(2); const n = process.argv[i + 1]; if (n === undefined || n.startsWith("--")) args[k] = true; else { args[k] = n; i++; } }
}
const ROOT = path.resolve(args.root || path.join(HERE, ".."));
const MAPS = (args.maps || "isla_viva,ashgrid,deepwood").split(",").filter(Boolean);
const SEEDS = (args.seeds || "1,7").split(",").filter(Boolean).map(Number);
const PLANT = args.plant || null;
const LOW = args["low-build"] ? String(args["low-build"]).split(":") : null;
const OUT = args.out;
const r3 = (v) => Math.round(v * 1000) / 1000;
const CARFILE = /assets\/props\/cars_cc\/|(^|\/)car\.glb|assets\/props\/cars\/|palette_car/;
const NAV_CARS = 12, NAV_OUT = 2.5, NAV_HALF = 18;

const E = await makeEnv({ root: ROOT, vendor: args.vendor });
const THREE = E.THREE;
const mod = await E.importMaps();
const req = createRequire(import.meta.url);
const NGmod = req(path.join(ROOT, "runtime", "sim", "navgrid.js"));
const NG = NGmod && NGmod.bakeTown ? NGmod : globalThis.FFG && globalThis.FFG.sim && globalThis.FFG.sim.NavGrid;

const boxDist = (c, x, z) => Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ));
const boxGap = (a, b) => Math.hypot(Math.max(a.minX - b.maxX, 0, b.minX - a.maxX), Math.max(a.minZ - b.maxZ, 0, b.minZ - a.maxZ));
const bandMeets = (a, y0, y1) => a.minY < y1 && a.maxY > y0;

const builds = [];
const jobs = [];
for (const mapId of MAPS) for (const seed of SEEDS) jobs.push({ mapId, seed, tier: "high" });
if (LOW) jobs.push({ mapId: LOW[0], seed: Number(LOW[1] || 7), tier: "low", lowOnly: true });
for (const job of jobs) {
  const { mapId, seed, tier } = job;
  const t0 = Date.now();
  globalThis.__LC_BOXES = null;
  const W = E.makeW(seed);
  W.settings = { graphics: tier };
  const glbLog = [], ld = W.kernel.loadGLTF;
  W.kernel.loadGLTF = (url) => { glbLog.push(String(url)); return ld(url); };
  E.fetchLog.length = 0;
  const wl = console.warn; const warns = []; console.warn = (...a) => { warns.push(a.map(String).join(" ").slice(0, 200)); };
  let M;
  try { M = await mod.buildMap(W, mapId); } finally { console.warn = wl; }
  const C = M.cars || {}, items = C.items || [];
  const loads = { glb: glbLog.filter((u) => CARFILE.test(u)), fetch: E.fetchLog.filter((u) => CARFILE.test(u)), carWarn: warns.filter((w) => /car/i.test(w)).slice(0, 5) };
  const rec = { map: mapId, seed, tier, switch: mod.WORLD_CARS === undefined ? null : mod.WORLD_CARS, genVersion: M.genVersion, loads, ms: 0,
    counts: { kept: items.length, dropped: C.dropped || null, candidates: items.length + Object.values(C.dropped || {}).reduce((a, b) => a + b, 0),
      bySet: items.reduce((o, it) => ((o[it.cset] = (o[it.cset] || 0) + 1), o), {}), byModel: items.reduce((o, it) => ((o[it.model] = (o[it.model] || 0) + 1), o), {}),
      paintable: items.filter((it) => it.paint != null).length, drawn: !!(C.models && C.mesh) },
    planted: null };
  if (job.lowOnly) { rec.ms = Date.now() - t0; builds.push(rec); process.stderr.write(`cars_node ${mapId} seed ${seed} (${tier}): ${rec.ms} ms, ${items.length} cars\n`); continue; }

  const colsOf = () => { const m = new Map(); for (const c of M.colliders) if (c.prop === "car" && !c.dead) { if (!m.has(c.idx)) m.set(c.idx, []); m.get(c.idx).push(c); } return m; };
  // ---- plants (in memory, after the build) ----
  if (PLANT === "no-collider" && items.length) {
    let n = 0; for (const c of M.colliders) if (c.prop === "car" && c.idx === 0) { c.dead = true; n++; }
    rec.planted = "no-collider: car 0 (" + items[0].model + " at " + r3(items[0].x) + "," + r3(items[0].z) + "): " + n + " colliders killed";
  }
  const doorPts = [];
  for (const D of M.doors || []) if (Number.isFinite(D.x)) doorPts.push({ x: D.x, z: D.z, src: "map.doors" });
  for (const H of M.houses || []) for (const d of H.doors || []) if (Number.isFinite(d.x)) doorPts.push({ x: d.x, z: d.z, src: "house" });
  if (PLANT === "doorway" && items.length && doorPts.length) {
    const it = items[0], d = doorPts[0], dx = d.x - it.x, dz = d.z - it.z;
    for (const c of M.colliders) if (c.prop === "car" && c.idx === 0) { c.minX += dx; c.maxX += dx; c.minZ += dz; c.maxZ += dz; }
    it.x += dx; it.z += dz;
    rec.planted = "doorway: car 0 (" + it.model + ") moved " + r3(Math.hypot(dx, dz)) + " m onto the door at " + r3(d.x) + "," + r3(d.z);
  }
  const cols = colsOf();

  // ---- cover: the drawn near model inside its car's boxes ----
  const models = C.models;
  const cover = { measured: 0, noModel: 0, carsWithoutCollider: [], worstXZ: 0, worstY: 0, worst: null, vertsOut: 0, verts: 0, overhangMax: null, overhangP50: null, overhangWorst: null };
  const ratios = [];
  if (models) {
    const Q = new THREE.Quaternion(), Qt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), vt = new THREE.Vector3(), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), Mx = new THREE.Matrix4(), v = new THREE.Vector3();
    items.forEach((it, i) => {
      const geo = models[it.model] && models[it.model].near;
      if (!geo) { cover.noModel++; return; }
      const bs = cols.get(i) || [];
      if (!bs.length) { cover.carsWithoutCollider.push({ i, model: it.model, x: r3(it.x), z: r3(it.z), cset: it.cset }); }
      Q.setFromAxisAngle(up, it.ry || 0);
      if (it.tx || it.tz) { Qt.setFromUnitVectors(up, vt.set(-it.tx, 1, -it.tz).normalize()); Q.premultiply(Qt); }
      Mx.compose(P.set(it.x, it.y, it.z), Q, S1);
      const pos = geo.attributes.position;
      let wxz = 0, wy = 0;
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k).applyMatrix4(Mx);
        cover.verts++;
        let best = Infinity, bestY = Infinity;
        for (const c of bs) {
          const dxz = boxDist(c, v.x, v.z), dy = Math.max(c.minY - v.y, 0, v.y - c.maxY), d = Math.hypot(dxz, dy);
          if (d < best) { best = d; bestY = dy; }
        }
        if (best > 0.10) cover.vertsOut++;
        if (best > wxz) { wxz = best; wy = bestY; }
      }
      if (bs.length) {
        // overhang: how far the car's boxes reach past its drawn footprint (the near model's own x / z extent, in the car's frame): a 0.1 m grid over
        // every box, each point taken into the car's frame (inverse yaw) and measured outside the drawn rectangle
        geo.computeBoundingBox(); const bb = geo.boundingBox, c0 = Math.cos(it.ry || 0), s0 = Math.sin(it.ry || 0);
        let oh = 0;
        for (const c of bs) for (let x = c.minX; x <= c.maxX + 1e-6; x += 0.1) for (let z = c.minZ; z <= c.maxZ + 1e-6; z += 0.1) {
          const dx = x - it.x, dz = z - it.z, u = dx * c0 - dz * s0, w = dx * s0 + dz * c0;
          const o = Math.hypot(Math.max(bb.min.x - u, 0, u - bb.max.x), Math.max(bb.min.z - w, 0, w - bb.max.z));
          if (o > oh) oh = o;
        }
        ratios.push(oh);
        if (oh > (cover.overhangWorst ? cover.overhangWorst.m : -1)) cover.overhangWorst = { m: r3(oh), i, model: it.model, ry: r3(it.ry || 0), tilt: r3(Math.hypot(it.tx || 0, it.tz || 0)) };
      }
      cover.measured++;
      if (wxz > cover.worstXZ) { cover.worstXZ = r3(wxz); cover.worstY = r3(wy); cover.worst = { i, model: it.model, cset: it.cset, x: r3(it.x), z: r3(it.z), ry: r3(it.ry || 0), tilt: r3(Math.hypot(it.tx || 0, it.tz || 0)) }; }
    });
    ratios.sort((a, b) => a - b);
    cover.overhangMax = ratios.length ? r3(ratios[ratios.length - 1]) : null;
    cover.overhangP50 = ratios.length ? r3(ratios[Math.floor(ratios.length / 2)]) : null;
  } else cover.note = "the car GLB was not decoded (no drawn geometry): cover not measured";
  rec.cover = cover;

  // ---- keep-out ----
  const ko = { doors: doorPts.length, gates: 0, ramps: 0, solid: 0, portals: (M.portals || []).length, loot: (M.lootPoints || []).length, viol: [], minDoor: Infinity, minGate: Infinity, minRamp: Infinity, minPortal: Infinity, minLoot: Infinity, fenceHits: 0, carOverlap: 0 };
  const gates = []; for (const F of M.fencedAreas || []) if (F.gate) gates.push({ x: F.gate[0], z: F.gate[1], half: (F.gateW || 6) / 2 });
  ko.gates = gates.length;
  const ramps = M.colliders.filter((c) => c.kind === "ramp" && !c.dead); ko.ramps = ramps.length;
  const solid = (M.r5Solid || []).filter((c) => !c.dead); ko.solid = solid.length;
  const allBoxes = [];
  for (const [i, bs] of cols) for (const c of bs) allBoxes.push([i, c]);
  const near = (c, x, z, r) => x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r;
  for (const [i, bs] of cols) {
    const it = items[i], tag = { i, model: it.model, cset: it.cset, x: r3(it.x), z: r3(it.z) };
    let y0 = Infinity, y1 = -Infinity; for (const c of bs) { y0 = Math.min(y0, c.minY); y1 = Math.max(y1, c.maxY); }
    const dMin = (x, z) => Math.min(...bs.map((c) => boxDist(c, x, z)));
    for (const d of doorPts) { if (!near(bs[0], d.x, d.z, 8)) continue; const q = dMin(d.x, d.z); ko.minDoor = Math.min(ko.minDoor, q); if (q < 1.0) ko.viol.push(Object.assign({ what: "door", clear: r3(q), at: [r3(d.x), r3(d.z)] }, tag)); }
    for (const g of gates) { if (!near(bs[0], g.x, g.z, 10)) continue; const q = dMin(g.x, g.z) - g.half; ko.minGate = Math.min(ko.minGate, q); if (q < 0.5) ko.viol.push(Object.assign({ what: "gate", clear: r3(q), at: [r3(g.x), r3(g.z)] }, tag)); }
    for (const p of M.portals || []) { if (!near(bs[0], p.x, p.z, 10)) continue; const q = dMin(p.x, p.z); ko.minPortal = Math.min(ko.minPortal, q); if (q < 3.5) ko.viol.push(Object.assign({ what: "portal", clear: r3(q), at: [r3(p.x), r3(p.z)] }, tag)); }
    for (const c of bs) {
      for (const r of ramps) { if (!bandMeets(r, y0, y1) || !near(r, (c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2, 8)) continue; const q = boxGap(c, r); ko.minRamp = Math.min(ko.minRamp, q); if (q < 0.5) { ko.viol.push(Object.assign({ what: "stair/ramp", clear: r3(q) }, tag)); break; } }
      for (const s of solid) { if (!bandMeets(s, c.minY, c.maxY) || !near(s, (c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2, 6)) continue; if (boxGap(c, s) <= 0) { ko.fenceHits++; ko.viol.push(Object.assign({ what: "fence/solid", clear: 0 }, tag)); break; } }
    }
    for (const p of M.lootPoints || []) {
      if (!near(bs[0], p.x, p.z, 8)) continue;
      const bb = bs.filter((c) => bandMeets(c, p.y - 0.3, p.y + 0.5));
      if (!bb.length) continue;
      const q = Math.min(...bb.map((c) => boxDist(c, p.x, p.z))); ko.minLoot = Math.min(ko.minLoot, q);
      if (q < 0.5) ko.viol.push(Object.assign({ what: "loot/chest", kind: p.kind || null, clear: r3(q), at: [r3(p.x), r3(p.y), r3(p.z)] }, tag));
    }
  }
  // car vs car
  for (let a = 0; a < allBoxes.length; a++) for (let b = a + 1; b < allBoxes.length; b++) {
    const [ia, A] = allBoxes[a], [ib, B] = allBoxes[b];
    if (ia === ib || !bandMeets(A, B.minY, B.maxY)) continue;
    if (A.minX < B.maxX && A.maxX > B.minX && A.minZ < B.maxZ && A.maxZ > B.minZ) { ko.carOverlap++; if (ko.viol.length < 60) ko.viol.push({ what: "car-overlap", i: ia, j: ib, at: [r3(items[ia].x), r3(items[ia].z)] }); }
  }
  for (const k of ["minDoor", "minGate", "minRamp", "minPortal", "minLoot"]) ko[k] = Number.isFinite(ko[k]) ? r3(ko[k]) : null;
  ko.violN = ko.viol.length; ko.viol = ko.viol.slice(0, 30);
  rec.keepout = ko;

  // ---- nav: the bots' planner goes around a car ----
  const nav = { tried: 0, planned: 0, around: 0, through: [], noPath: [], straightOpen: 0, note: null };
  if (!NG || !NG.bakeTown) nav.note = "navgrid.js has no bakeTown";
  else if (items.length) {
    const pickIdx = [0]; const step = Math.max(1, Math.floor(items.length / (NAV_CARS - 1)));
    for (let i = step; i < items.length && pickIdx.length < NAV_CARS; i += step) pickIdx.push(i);
    const rects = pickIdx.map((i) => ({ blocks: [{ x0: items[i].x - NAV_HALF, z0: items[i].z - NAV_HALF, x1: items[i].x + NAV_HALF, z1: items[i].z + NAV_HALF }] }));
    const bakeOpts = { waterY: M.waterY, portals: M.portals };
    if (typeof NG.tallFurniture === "function") bakeOpts.noFloor = NG.tallFurniture(M);
    const town = NG.bakeTown(M.colliders, M.heightAt, rects, bakeOpts);
    const Wg = town.world;
    for (const i of pickIdx) {
      const it = items[i];
      const fx = Math.sin(it.ry || 0), fz = Math.cos(it.ry || 0);
      // the car's half length from its live boxes (or, killed by the plant, from all its boxes dead or alive)
      const bsAll = M.colliders.filter((c) => c.prop === "car" && c.idx === i);
      if (!bsAll.length) continue;
      let hl = 0; for (const c of bsAll) for (const [x, z] of [[c.minX, c.minZ], [c.maxX, c.minZ], [c.minX, c.maxZ], [c.maxX, c.maxZ]]) hl = Math.max(hl, Math.abs((x - it.x) * fx + (z - it.z) * fz));
      const ax = it.x + fx * (hl + NAV_OUT), az = it.z + fz * (hl + NAV_OUT), bx = it.x - fx * (hl + NAV_OUT), bz = it.z - fz * (hl + NAV_OUT);
      const ay = M.heightAt(ax, az), by = M.heightAt(bx, bz);
      // both ends must stand free (a car parked nose-to-tail with another, against a wall): such a car is skipped, not judged
      const free = (x, z, y) => !M.colliders.some((c) => !c.dead && c.kind !== "ramp" && x > c.minX - 0.5 && x < c.maxX + 0.5 && z > c.minZ - 0.5 && z < c.maxZ + 0.5 && c.maxY > y + 0.3 && c.minY < y + 1.8);
      if (!free(ax, az, ay) || !free(bx, bz, by) || (M.waterY > -100 && (ay < M.waterY + 0.2 || by < M.waterY + 0.2))) continue;
      nav.tried++;
      // the straight line crosses the car's boxes (all of them, live or killed: the plant must not make this row vacuous)
      let crosses = false;
      for (let s = 0; s <= 1.0001; s += 0.02) { const x = ax + (bx - ax) * s, z = az + (bz - az) * s; if (bsAll.some((c) => x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ)) { crosses = true; break; } }
      if (!crosses) nav.straightOpen++;
      const p = NG.findPath(Wg, ax, ay, az, bx, by, bz);
      const ok = p && p.length && Math.hypot(p[p.length - 1].x - bx, p[p.length - 1].z - bz) < 1.6;
      if (!ok) { nav.noPath.push({ i, model: it.model, cset: it.cset, x: r3(it.x), z: r3(it.z), why: Wg.lastFail || "partial" }); continue; }
      nav.planned++;
      // does the planned path enter the car (any of its boxes, live or killed, shrunk 0.05 m)?
      let inside = false;
      const pts = [{ x: ax, z: az }].concat(p);
      for (let k = 0; k + 1 < pts.length && !inside; k++) for (let s = 0; s <= 1.0001; s += 0.1) {
        const x = pts[k].x + (pts[k + 1].x - pts[k].x) * s, z = pts[k].z + (pts[k + 1].z - pts[k].z) * s;
        if (bsAll.some((c) => x > c.minX + 0.05 && x < c.maxX - 0.05 && z > c.minZ + 0.05 && z < c.maxZ - 0.05)) { inside = true; break; }
      }
      if (inside) nav.through.push({ i, model: it.model, cset: it.cset, x: r3(it.x), z: r3(it.z) }); else nav.around++;
    }
  }
  rec.nav = nav;
  rec.ms = Date.now() - t0;
  builds.push(rec);
  try { if (typeof M.dispose === "function") M.dispose(); } catch (e) { /* ignore */ }
  process.stderr.write(`cars_node ${mapId} seed ${seed}: ${rec.ms} ms, ${items.length} cars, ${M.colliders.length} colliders, switch ${mod.WORLD_CARS}\n`);
}
// the files a client downloads for the cars (bytes on disk; cars.js loads ONE of the two GLBs per tier, plus the meshopt decoder the kernel lazily imports)
const fsz = (rel) => { try { return fs.statSync(path.join(ROOT, rel)).size; } catch (e) { return null; } };
const files = { "assets/props/cars_cc/cars.glb": fsz("assets/props/cars_cc/cars.glb"), "assets/props/cars_cc/cars_low.glb": fsz("assets/props/cars_cc/cars_low.glb"),
  "assets/vendor/three/examples/jsm/libs/meshopt_decoder.module.js": fsz("assets/vendor/three/examples/jsm/libs/meshopt_decoder.module.js") };
const doc = { root: ROOT, plant: PLANT, files, builds };
if (OUT) fs.writeFileSync(OUT, JSON.stringify(doc)); else process.stdout.write(JSON.stringify(doc, null, 1).slice(0, 6000));
