// cars_node.mjs - the Node half of carscheck.py (owner ruling 2026-12-01: "remove toy cars ... no cars should be in the game"). NO browser, NO server, NO file edited.
//
//   node cars_node.mjs --root <game dir> [--maps isla_viva,ashgrid,deepwood] [--seeds 7] --out cars.json
//
// Imports the UNMODIFIED <root>/runtime/3d/royale/maps.js through world_env.mjs and builds each (map, seed). Per build it reports what carscheck.py judges:
//   switch     the WORLD_CARS export of that maps.js
//   drawn      car instances: props.car + the rotation-cover cars (M.propInstances / M.coverInstances), and "cars/*" entries in the town kit list (M.city.kit)
//   loads      every GLB the build asked for (W.kernel.loadGLTF) and every root-relative fetch (world_env's fetchLog): car.glb, assets/props/cars/*, palette_car
//   colliders  colliders tagged prop "car"; the exact boxes citykit.colliderFor gives for every REMOVED kit car (any of them still in M.colliders = an invisible wall);
//              the whole collider list as signatures (carscheck diffs a switch-off build against a switch-on build of the same map and seed)
//   cars       M.cars (the removed anchors, the cover walls) and, for a switch-on build, the cover cars that survived grounding (the "old cover-car count")
//   loot       every loot / chest point within 2.6 m of a removed car's anchor, with its height over the ground (a point floating where a car was)
import fs from "node:fs";
import path from "node:path";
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
const SEEDS = (args.seeds || "7").split(",").filter(Boolean).map(Number);
const OUT = args.out;
const r3 = (v) => Math.round(v * 1000) / 1000;
const CARRE = /(^|\/)car\.glb|assets\/props\/cars\/|palette_car/;

const E = await makeEnv({ root: ROOT, vendor: args.vendor });
const mod = await E.importMaps();
const lootMod = await import(pathToFileURL(path.join(ROOT, "runtime", "3d", "royale", "loot.js")).href);
const CK = await import(pathToFileURL(path.join(ROOT, "runtime", "3d", "royale", "citykit.js")).href);
const sig = (c) => [c.kind, r3(c.minX), r3(c.maxX), r3(c.minY), r3(c.maxY), r3(c.minZ), r3(c.maxZ), c.prop || "-"].join(",");
const builds = [];
for (const mapId of MAPS) for (const seed of SEEDS) {
  const t0 = Date.now();
  globalThis.__LC_BOXES = null;
  const W = E.makeW(seed);
  const glbLog = [], ld = W.kernel.loadGLTF;
  W.kernel.loadGLTF = (url) => { glbLog.push(String(url)); return ld(url); };
  E.fetchLog.length = 0;
  const M = await mod.buildMap(W, mapId);
  const kit = (M.city && M.city.kit) || [];
  const pi = M.propInstances || {}, ci = M.coverInstances || {};
  const alive = (l) => (l || []).filter((it) => !it.dead && !it.drop);
  const C = M.cars || null;
  const removed = C ? C.removed : [];
  // the exact boxes of every removed kit car: still in the collider list = an invisible wall
  const all = new Map();
  for (const c of M.colliders) { const s = sig(c); all.set(s, (all.get(s) || 0) + 1); }
  let kitCarBoxes = 0, kitCarBoxesLeft = 0;
  const kitCarSigs = [];
  for (const r of removed) if (r.set === "kit") for (const c of CK.colliderFor(r.type, r.x, r.y, r.z, r.rot)) { kitCarBoxes++; kitCarSigs.push(sig(c)); if (all.has(sig(c))) kitCarBoxesLeft++; }
  // (a switch-on build: the kit cars still in the list - their boxes are the car colliders the switch-off build must have lost)
  for (const e of kit) if (/^cars\//.test(e.type)) for (const c of CK.colliderFor(e.type, e.x, e.y, e.z, e.rot, e.scale, e.sy)) kitCarSigs.push(sig(c));
  // loot / chests where a car was
  const lootNear = [];
  const pts = (M.lootPoints || []);
  for (const r of removed) for (const p of pts) {
    const dx = p.x - r.x, dz = p.z - r.z;
    if (dx * dx + dz * dz < 2.6 * 2.6) lootNear.push({ set: r.set, kind: p.kind, x: r3(p.x), z: r3(p.z), up: r3(p.y - M.heightAt(p.x, p.z)), house: p.house != null });
  }
  // the items loot.js populate() spawns (settled against the STATIC colliders): an item within 2.6 m of a removed car must rest on what is there now -
  // its gap over the highest support under it (the ground or a collider top at or below it): carscheck's bar is 0.7 m (an item rests 0.5 m, a chest 0.6 m over it)
  const items = [];
  try {
    W.map = M; W.mapId = mapId;
    const w0 = console.warn, l0 = console.log; console.warn = () => {}; console.log = () => {};
    try { if (!W.__lootInit) { lootMod.init(W); W.__lootInit = true; } lootMod.populate(W); } finally { console.warn = w0; console.log = l0; }
    const gapOf = (x, y, z) => {
      let sup = M.heightAt(x, z);
      for (const c of M.colliders) if (!c.dead && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ && c.maxY <= y + 0.05 && c.maxY > sup) sup = c.maxY;
      return y - sup;
    };
    const all = lootMod.debugItems();
    for (const it of all) for (const r of removed) {
      const dx = it.pos.x - r.x, dz = it.pos.z - r.z;
      if (dx * dx + dz * dz < 2.6 * 2.6) { items.push({ set: r.set, x: r3(it.pos.x), y: r3(it.pos.y), z: r3(it.pos.z), gap: r3(gapOf(it.pos.x, it.pos.y, it.pos.z)), ground: r3(it.pos.y - M.heightAt(it.pos.x, it.pos.z)) }); break; }
    }
    items.n = all.length;
  } catch (e) { items.error = String(e && e.message || e).slice(0, 200); }
  // a cover wall's collider: a box whose centre is within 0.3 m of the wall's and that stands >= 1.3 m over the ground at the wall's spot
  const walls = (C && C.coverWalls || []).map((w) => {
    const g = M.heightAt(w.x, w.z);
    const hit = M.colliders.some((c) => Math.abs((c.minX + c.maxX) / 2 - w.x) < 0.3 && Math.abs((c.minZ + c.maxZ) / 2 - w.z) < 0.3 && c.maxY - g >= 1.3 && !c.prop);
    return { x: w.x, z: w.z, w: w.w, h: w.h, quarter: w.quarter, collider: hit, top: r3(Math.max(...M.colliders.filter((c) => Math.abs((c.minX + c.maxX) / 2 - w.x) < 0.3 && Math.abs((c.minZ + c.maxZ) / 2 - w.z) < 0.3).map((c) => c.maxY - g), -1)) };
  });
  const coverAlive = alive(ci.car);
  builds.push({
    map: mapId, seed, switch: mod.WORLD_CARS === undefined ? null : mod.WORLD_CARS,
    drawn: { wreck: alive(pi.car).length, cover: coverAlive.length, kit: kit.filter((e) => /^cars\//.test(e.type)).length },
    coverCarsOn: coverAlive.map((it) => [r3(it.x), r3(it.z)]),
    loads: { glb: glbLog.filter((u) => CARRE.test(u)), fetch: E.fetchLog.filter((u) => CARRE.test(u)), glbTotal: glbLog.length, fetchTotal: E.fetchLog.length },
    colliders: { total: M.colliders.length, carTagged: M.colliders.filter((c) => c.prop === "car" && !c.dead).length, kitCarBoxes, kitCarBoxesLeft, kitCarSigs, sigs: [...all.entries()] },
    lootSigs: pts.map((p) => (p.kind || "-") + ":" + r3(p.x) + "," + r3(p.y) + "," + r3(p.z)),
    cars: C ? { enabled: C.enabled, wrecks: C.wrecks, coverCars: C.coverCars, kitCars: C.kitCars, removed: removed.length,
                removedBySet: removed.reduce((o, r) => ((o[r.set] = (o[r.set] || 0) + 1), o), {}), removedCover: removed.filter((r) => r.set === "cover").map((r) => [r3(r.x), r3(r.z)]), walls } : null,
    lootNear, itemsNear: items, itemsN: items.n, itemsError: items.error || null, ms: Date.now() - t0,
  });
  try { if (typeof M.dispose === "function") M.dispose(); } catch (e) { /* ignore */ }
  process.stderr.write(`cars_node ${mapId} seed ${seed}: ${Date.now() - t0} ms, ${M.colliders.length} colliders, switch ${mod.WORLD_CARS}\n`);
}
const doc = { root: ROOT, builds };
if (OUT) fs.writeFileSync(OUT, JSON.stringify(doc)); else process.stdout.write(JSON.stringify(doc, null, 1).slice(0, 4000));
