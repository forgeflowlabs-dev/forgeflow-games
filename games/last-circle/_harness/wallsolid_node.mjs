// wallsolid_node.mjs - the Node half of the 'wallsolid' gate (r5/walls build, 2026-12-08; owner: "you missed basic collisions with the walls around some towns").
// NO browser, NO server, NO file edited. Judged by _harness/wallsolid.py.
//
//   node _harness/wallsolid_node.mjs --root <game dir> [--vendor <three>] [--maps ashgrid,isla_viva,deepwood] [--seeds 1,7,1234,2026] --out res.json
//                                    [--no-walk] [--no-reach] [--walk-n 24]
//
// Per (map, seed) the UNMODIFIED <root>/runtime/3d/royale/maps.js builds the map through world_env.mjs, whose "three" shim records every BoxGeometry maps.js makes
// with its creating call stack (globalThis.__LC_BOXES). Measured per build:
//   pieces     every STANDING box (bottom at or under the ground + 0.3 m, >= 0.6 m of it over the ground): its long centre line is walked every 0.1 m and the GAME's
//              own query (M.queryCollidersY: the mover, the bullets and the bots read the same list) is asked which live colliders hold the point. Per piece: the
//              longest run with NO collider in the body band (ground + 0.6 .. min(top, ground + 1.75)) = gap; the collider cover is followed UP from that band
//              through stacked colliders (seams <= 0.15 m) and compared with the drawn top: shortBody = min(top, ground + 1.8) - covered top (the audit's measure),
//              shortTop = top - covered top (uncapped). kind: fence (addFenceBoard via addFence), decor (a compound yard's dressing, buildCompoundDecor `at`),
//              landmark (buildLandmark `B`), other.
//   hop        fence pieces: the tallest top of the fence's OWN collider cover (colliders no wider across the run than the board + 0.5 m: a run that meets a building
//              stacks onto the building's wall) over the LOWER of the ground at the board and 0.6 m to either side of it (a player on that side has to clear it)
//   bullets    every piece >= 0.8 m tall and >= 1.0 m long plus every new-kind solid piece: shots ACROSS it (perpendicular, 2.4 m long) every 0.5 m at ground + 0.7
//              and at min(top - 0.2, ground + 1.6), the collider list exactly as weapons.js testSegment gets it (M.queryColliders(mid, half + 0.6)) and the SIM's
//              segment test (K.segmentColliders): a shot that crosses a piece and hits nothing went through it
//   walks      the REAL mover (player.js tick, mover_env.mjs): up to --walk-n fence panels and --walk-n decor / landmark pieces, walked straight AT from 2 m
//              (must not reach the far side), and the same fence panels walked at WITH a jump 0.7 m before the board (must cross: a fence never traps)
//   reach      M.fencedAreas (the solid fence rings): the bots' grid (NavGrid.bakeTown over the rings' rects, tall furniture as in bots.js) plans from a point
//              5 m outside the side OPPOSITE the gate to (a) every open point of a 3 m lattice inside the ring and (b) every ground-level loot / chest point
//              inside it; one plan per ring is WALKED by the real mover
//   lootIn     loot / chest points inside (0.45 m grown) the footprint of a solid fence / decor / landmark piece, at its height
//   query      the collider hash's cost: colliders the 4 m / 8 m / 16 m hash cells hold that a mover query (r 1.6) scans, and that it returns, over a fixed
//              point set (every loot point + 3000 seeded map points + a 4 m lattice over every fenced compound of the layout): mean / p95; and the wall time
// (round 2, after the independent review, 2026-12-09) - every one of these reads M.r5Solid (the colliders this build made solid; absent on the base commit = null):
//   float      fence pieces: the largest height of the drawn board's BOTTOM edge over the ground under it (the centre line and both faces, every 0.1 m)
//   stick      every r5 collider: how far it stands out of the drawn boxes (points on its faces above the ground, every <= 0.25 m: the distance to the nearest
//              drawn box, exact for a rectangular box and an upper bound for a sheared one) - max per build + the worst examples
//   doors      every r5 collider against every outside door's keep-clear zone (DOOR_KEEP 2.0 m out along the door's outward normal, +-1.0 m across; the
//              door's body band); every r5 collider against every furnished house's box (> 0.05 m into it on both axes, at a height inside the house)
//   lootClear  every loot / chest point outside the furnished houses: the horizontal clearance to the nearest r5 collider whose span meets its band (0.3 m under
//              to 0.5 m over it); and PICKUP REACH for each point within 1.5 m of one: a capsule (r 0.45) stands on open ground within 1.0 m of it (the point
//              itself first, then 16 headings x 0.5 / 1.0 m) with an open line from its chest (feet + 1.2 m) to the point (the sim's segment test)
//   bots       every square fence ring (paddocks, fields: outside the towns' nav grid): the REAL bot planner (bots.js debugNav().findPathGame - the window
//              planner there, as in a match) plans, the real mover walks, re-planning on arrival / a partial route (<= 10 plans): from inside the ring (the side
//              opposite the gate) to 5 m outside that side, and back in
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeEnv } from "./world_env.mjs";
import { loadPlayer, makeGameW, makeMover, follow, walkLine } from "./mover_env.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const has = (k) => argv.includes("--" + k);
const arg = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : d; };
const ROOT = path.resolve(arg("root", path.join(HERE, "..")));
const MAPS = arg("maps", "ashgrid,isla_viva,deepwood").split(",").filter(Boolean);
const SEEDS = arg("seeds", "1,7,1234,2026").split(",").filter(Boolean).map(Number);
const OUT = arg("out", null);
const WALK_N = +arg("walk-n", 24);
const DO_WALK = !has("no-walk"), DO_REACH = !has("no-reach"), DO_BOTS = !has("no-bots");
Error.stackTraceLimit = 25;

const E = await makeEnv({ root: ROOT, vendor: arg("vendor", null) });
const { buildMap } = await E.importMaps();
const req = createRequire(import.meta.url);
const NGmod = req(path.join(ROOT, "runtime", "sim", "navgrid.js"));
const NG = NGmod && NGmod.bakeTown ? NGmod : globalThis.FFG && globalThis.FFG.sim && globalThis.FFG.sim.NavGrid;
const K = E.SIM;
const Pmod = DO_WALK || DO_REACH || DO_BOTS ? await loadPlayer(ROOT) : null;
const BOTS = DO_BOTS ? await import(pathToFileURL(path.join(ROOT, "runtime", "3d", "royale", "bots.js")).href) : null;
// BoxGeometry's 24 vertices: which ones are the corners (-,-,-), (+,-,-), (-,+,-), (-,-,+) of the unit box (the frame of a recorded box, see boxFrame)
const SIGN_IX = (() => {
  const g = new E.THREE.BoxGeometry(2, 2, 2), p = g.attributes.position, want = [[-1, -1, -1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
  return want.map((s) => { for (let k = 0; k < p.count; k++) if (p.getX(k) === s[0] && p.getY(k) === s[1] && p.getZ(k) === s[2]) return k; return -1; });
})();

const HELPERS = /^(addBox|addBoxR|stoneBox|addFenceBoard|addFence|addFenceSquareGated|fenceColliders|fencePanel|fenceFit|buildFences|addStilt|boxUT|part|box|addSlabHole|buildMap\.addBox|Object\.addBox|boxColliders|wallBox|seg|slab)$/;
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
function framesOf(stack) {
  const out = [];
  for (const l of String(stack || "").split("\n").slice(1)) {
    const m = l.match(/at (?:async )?(?:Object\.)?([A-Za-z0-9_$.<>]+)? ?\(?.*maps\.js[^:]*:(\d+):\d+/);
    if (m) out.push([m[1] || "<anon>", +m[2]]);
  }
  return out;
}
const pctl = (a, p) => { if (!a.length) return null; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
function mulberry(a) { return () => { a |= 0; a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const results = [];
const w0 = console.warn, l0 = console.log;
for (const mapId of MAPS) for (const seed of SEEDS) {
  const t0 = Date.now();
  console.warn = () => {}; console.log = () => {};
  globalThis.__LC_BOXES = [];
  let M;
  try { M = await buildMap(E.makeW(seed), mapId); }
  catch (e) { console.warn = w0; console.log = l0; results.push({ map: mapId, seed, error: String(e && e.stack || e).slice(0, 600) }); continue; }
  const raw = globalThis.__LC_BOXES; globalThis.__LC_BOXES = null;
  const H = M.heightAt;
  const tBuild = Date.now() - t0;
  // ---------------- the standing boxes ----------------
  const boxes = [];
  for (const b of raw) {
    const p = b.geo.attributes.position; if (!p) continue;
    const cs = [];
    for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); if (!cs.some((c) => Math.abs(c[0] - x) < 1e-5 && Math.abs(c[1] - y) < 1e-5 && Math.abs(c[2] - z) < 1e-5)) cs.push([x, y, z]); }
    if (cs.length !== 8) continue;
    let minY = 1e9, maxY = -1e9, cx = 0, cz = 0;
    for (const c of cs) { minY = Math.min(minY, c[1]); maxY = Math.max(maxY, c[1]); cx += c[0] / 8; cz += c[2] / 8; }
    let sxx = 0, szz = 0, sxz = 0;
    for (const c of cs) { const dx = c[0] - cx, dz = c[2] - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(ang), uz = Math.sin(ang);
    let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
    for (const c of cs) { const a = (c[0] - cx) * ux + (c[2] - cz) * uz, q = -(c[0] - cx) * uz + (c[2] - cz) * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, q); c1 = Math.max(c1, q); }
    const L = a1 - a0, T = c1 - c0;
    const g = H(cx, cz);
    if (minY > g + 0.3) continue;
    if (maxY - g < 0.6) continue;
    if (L < 0.08) continue;
    const endA = [1e9, -1e9], endB = [1e9, -1e9];
    for (const c of cs) { const a = (c[0] - cx) * ux + (c[2] - cz) * uz, e = a < (a0 + a1) / 2 ? endA : endB; e[0] = Math.min(e[0], c[1]); e[1] = Math.max(e[1], c[1]); }
    const fr = framesOf(b.stack);
    const siteF = fr.find((f) => !HELPERS.test(f[0])) || fr[0] || ["?", 0];
    const names = fr.map((f) => f[0]);
    const helper = fr.length ? fr[0][0] : "?";
    // (fencePanel: round 2's solid fence board, cut after the bake; addFenceBoard via addFence: the base commit's / round 1's)
    const kind = (helper === "fencePanel" || (helper === "addFenceBoard" && names.includes("addFence"))) ? "fence" : siteF[0] === "at" && names.includes("buildCompoundDecor") ? "decor" : (siteF[0] === "B" || names.includes("buildLandmark")) ? "landmark" : "other";
    boxes.push({ cx, cz, ux, uz, a0, a1, c0, c1, L, T, minY, maxY, endA, endB, site: siteF[0] + ":" + siteF[1], helper, kind });
  }
  // ---------------- coverage of each standing box ----------------
  const q = [];
  const list = [];
  const covAt = (x, z, lo, hi) => {                // -> { blk, top } : a collider meets the body band; the top of the cover followed up through stacked colliders
    const bandHi = Math.min(hi, lo + 1.75);
    const cols = M.queryCollidersY(x, z, 0.02, lo + 0.6, hi + 0.01, q);
    const iv = [];
    for (let k = 0; k < cols.length; k++) {
      const c = cols[k];
      if (c.dead || x < c.minX - 0.02 || x > c.maxX + 0.02 || z < c.minZ - 0.02 || z > c.maxZ + 0.02) continue;
      iv.push([c.minY, c.maxY]);
    }
    let blk = false, top = -1e9;
    for (const v of iv) if (v[1] >= lo + 0.6 && v[0] <= bandHi) { blk = true; top = Math.max(top, v[1]); }
    if (!blk) return { blk, top };
    iv.sort((a, b) => a[0] - b[0]);
    for (let grow = true; grow;) { grow = false; for (const v of iv) if (v[0] <= top + 0.15 && v[1] > top) { top = v[1]; grow = true; } }
    return { blk, top };
  };
  for (const b of boxes) {
    const n = Math.max(1, Math.ceil(b.L / 0.1));
    let nBar = 0, nBlk = 0, run = 0, maxRun = 0, sBody = 0, sTop = 0, runAt = null, tallest = 0, hop = 0, hopAt = null, wideN = 0, fl = -1e9, flAt = null;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, a = b.a0 + (b.a1 - b.a0) * u;
      const x = b.cx + b.ux * a, z = b.cz + b.uz * a;
      const g = H(x, z);
      const yLo = b.endA[0] + (b.endB[0] - b.endA[0]) * u, yHi = b.endA[1] + (b.endB[1] - b.endA[1]) * u;
      if (b.kind === "fence") {                    // (round 2) float: the board's bottom edge over the ground under it (centre line and both faces)
        const ht = b.T / 2, gt = Math.min(g, H(x - b.uz * ht, z + b.ux * ht), H(x + b.uz * ht, z - b.ux * ht));
        if (yLo - gt > fl) { fl = yLo - gt; flAt = [x, z]; }
      }
      const lo = Math.max(g, yLo), hi = yHi;
      if (hi - lo < 0.6) { run = 0; continue; }
      nBar++;
      tallest = Math.max(tallest, hi - lo);
      const cv = covAt(x, z, lo, hi);
      if (cv.blk) {
        nBlk++; run = 0;
        sBody = Math.max(sBody, Math.min(hi, lo + 1.8) - cv.top); sTop = Math.max(sTop, hi - cv.top);
        if (b.kind === "fence") {
          // the fence's OWN cover: the colliders at the point no wider across the run than the board + 0.5 m (a fence run that meets a building's wall
          // stacks onto that wall's collider - 11 m - which is the building, not a fence to hop); points where such a wide collider stands are counted
          const px = -b.uz, pz = b.ux;
          const gs = Math.min(g, H(x + px * 0.6, z + pz * 0.6), H(x - px * 0.6, z - pz * 0.6));
          const cols = M.queryCollidersY(x, z, 0.02, lo + 0.6, hi + 0.01, q);
          let own = -1e9, wide = false;
          const iv = [];
          for (let k = 0; k < cols.length; k++) {
            const c = cols[k];
            if (c.dead || x < c.minX - 0.02 || x > c.maxX + 0.02 || z < c.minZ - 0.02 || z > c.maxZ + 0.02) continue;
            const across = Math.abs(px) * (c.maxX - c.minX) + Math.abs(pz) * (c.maxZ - c.minZ);
            if (across > b.T + 0.5) { wide = true; continue; }
            iv.push([c.minY, c.maxY]);
          }
          for (const v of iv) if (v[1] >= lo + 0.6 && v[0] <= Math.min(hi, lo + 1.75)) own = Math.max(own, v[1]);
          iv.sort((a2, b2) => a2[0] - b2[0]);
          for (let grow = own > -1e8; grow;) { grow = false; for (const v of iv) if (v[0] <= own + 0.15 && v[1] > own) { own = v[1]; grow = true; } }
          if (wide) wideN++;
          if (own > -1e8 && own - gs > hop) { hop = own - gs; hopAt = [x, z]; }
        }
      } else { run += b.L / n; if (run > maxRun) { maxRun = run; runAt = [x, z, lo]; } }
    }
    if (!nBar) continue;
    b.h = tallest;
    list.push({ k: b.kind, site: b.site, helper: b.helper, x: r2(b.cx), z: r2(b.cz), L: r2(b.L), T: r2(b.T), h: r2(tallest), yaw: r3(Math.atan2(b.uz, b.ux)), bar: nBar, blk: nBlk, gap: r2(maxRun), gapAt: runAt && runAt.map(r2), sBody: r2(Math.max(0, sBody)), sTop: r2(Math.max(0, sTop)), hop: b.kind === "fence" ? r2(hop) : undefined, hopAt: hopAt && hopAt.map(r2), wide: b.kind === "fence" && wideN ? wideN : undefined,
               fl: b.kind === "fence" ? r3(fl) : undefined, flAt: b.kind === "fence" && flAt ? flAt.map(r2) : undefined });
    b.rec = list[list.length - 1];
  }
  // ---------------- bullets: the sim's segment test across every judged piece ----------------
  const bul = { shots: 0, through: 0, byKind: {}, ex: [] };
  for (const b of boxes) {
    if (!b.rec) continue;
    const judged = (b.L >= 1.0 && b.h >= 0.8) || (b.kind !== "other" && b.h >= 0.8);
    if (!judged) continue;
    const nS = Math.max(1, Math.round(b.L / 0.5)), px = -b.uz, pz = b.ux, half = Math.max(1.2, (b.c1 - b.c0) / 2 + 0.6);
    const kb = bul.byKind[b.kind] || (bul.byKind[b.kind] = { shots: 0, through: 0 });
    for (let i = 0; i < nS; i++) {
      const u = (i + 0.5) / nS, a = b.a0 + (b.a1 - b.a0) * u;
      const x = b.cx + b.ux * a + px * (b.c0 + b.c1) / 2, z = b.cz + b.uz * a + pz * (b.c0 + b.c1) / 2;
      const g = H(x, z), yLo = b.endA[0] + (b.endB[0] - b.endA[0]) * u, yHi = b.endA[1] + (b.endB[1] - b.endA[1]) * u, lo = Math.max(g, yLo);
      if (yHi - lo < 0.8) continue;
      for (const y of [lo + 0.7, Math.min(yHi - 0.2, lo + 1.6)]) {
        const ax = x - px * half, az = z - pz * half, bx = x + px * half, bz = z + pz * half;
        const cols = M.queryColliders(x, z, half + 0.6);
        const sh = cols && cols.length ? K.segmentColliders(ax, y, az, bx, y, bz, cols) : null;
        bul.shots++; kb.shots++;
        if (!sh) { bul.through++; kb.through++; if (bul.ex.length < 12) bul.ex.push({ k: b.kind, site: b.site, at: [r2(x), r2(y), r2(z)], h: r2(b.h) }); }
      }
    }
  }
  // ---------------- loot / chest points inside a solid fence / decor / landmark piece ----------------
  const lootIn = [];
  const LP = M.lootPoints || [];
  for (const b of boxes) {
    if (b.kind === "other" || !b.rec || b.h < 0.8) continue;
    const rx = Math.abs(b.ux) * (b.L / 2) + Math.abs(b.uz) * (b.T / 2) + 0.45, rz = Math.abs(b.uz) * (b.L / 2) + Math.abs(b.ux) * (b.T / 2) + 0.45;
    for (const p of LP) {
      if (Math.abs(p.x - b.cx) > rx || Math.abs(p.z - b.cz) > rz) continue;
      const a = (p.x - b.cx) * b.ux + (p.z - b.cz) * b.uz, c = -(p.x - b.cx) * b.uz + (p.z - b.cz) * b.ux;
      if (a < b.a0 - 0.45 || a > b.a1 + 0.45 || c < b.c0 - 0.45 || c > b.c1 + 0.45) continue;
      if (p.y < b.minY - 0.5 || p.y > b.maxY + 0.3) continue;
      lootIn.push({ k: b.kind, site: b.site, p: [r2(p.x), r2(p.y), r2(p.z)], kind: p.kind });
    }
  }
  // ---------------- the collider hash's cost ----------------
  const CELL = M.city ? ((M.houses && M.houses.length) ? 4 : 8) : 16;
  const cells = new Map(), key = (i, j) => (i + 8192) * 16384 + (j + 8192);
  for (const c of M.colliders) {
    const x0 = Math.floor(c.minX / CELL), x1 = Math.floor(c.maxX / CELL), z0 = Math.floor(c.minZ / CELL), z1 = Math.floor(c.maxZ / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const kk = key(i, j); cells.set(kk, (cells.get(kk) || 0) + 1); }
  }
  const pts = [];
  for (const p of LP) pts.push([p.x, p.z]);
  { const rr = mulberry(0x5a17 + seed), HALF = M.half || 1000; for (let i = 0; i < 3000; i++) pts.push([(rr() * 2 - 1) * HALF, (rr() * 2 - 1) * HALF]); }
  const lay = M.city && M.city.layout;
  if (lay) for (const T of lay.compounds || []) { const f = T.compound && T.compound.fence; if (!f || !f.length) continue; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const s of f) { x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); z0 = Math.min(z0, s[1], s[3]); z1 = Math.max(z1, s[1], s[3]); } for (let x = x0 - 4; x <= x1 + 4; x += 4) for (let z = z0 - 4; z <= z1 + 4; z += 4) pts.push([x, z]); }
  const scanned = [], returned = [], QR = 1.6;
  for (const [x, z] of pts) {
    let s = 0;
    for (let i = Math.floor((x - QR) / CELL); i <= Math.floor((x + QR) / CELL); i++) for (let j = Math.floor((z - QR) / CELL); j <= Math.floor((z + QR) / CELL); j++) s += cells.get(key(i, j)) || 0;
    scanned.push(s); returned.push(M.queryColliders(x, z, QR).length);
  }
  let best = Infinity;
  for (let rep = 0; rep < 5; rep++) { const ts = process.hrtime.bigint(); let acc = 0; for (const [x, z] of pts) acc += M.queryColliders(x, z, QR).length; best = Math.min(best, Number(process.hrtime.bigint() - ts) / pts.length); if (acc < 0) console.error(acc); }
  const query = { cell: CELL, points: pts.length, scannedMean: r2(mean(scanned)), scannedP95: pctl(scanned, 0.95), returnedMean: r2(mean(returned)), returnedP95: pctl(returned, 0.95), nsPerQueryBest: Math.round(best) };
  // ---------------- the real mover: walk at fences / pieces, hop the fences ----------------
  let walks = null;
  let GW = null, mover = null;
  if ((DO_WALK || DO_REACH) && Pmod) { GW = await makeGameW(E, Pmod, M, seed); mover = makeMover(GW, E.THREE); }
  const openAt = (x, z, rad) => { const g = H(x, z); if (!(g > M.waterY + 0.4)) return false; const cs = M.queryCollidersY(x, z, rad, g + 0.05, g + 1.8); for (let i = 0; i < cs.length; i++) if (!cs[i].dead) return false; return true; };
  if (DO_WALK && mover) {
    walks = { fenceBlocked: 0, fenceTried: 0, fenceCrossedOnWalk: [], hopTried: 0, hopCrossed: 0, hopFail: [], pieceBlocked: 0, pieceTried: 0, pieceCrossed: [] };
    const pick = (arr, n) => { if (arr.length <= n) return arr; const o = []; for (let i = 0; i < n; i++) o.push(arr[Math.floor((i + 0.5) * arr.length / n)]); return o; };
    const fences = pick(boxes.filter((b) => b.rec && b.kind === "fence" && b.L >= 1.0), WALK_N);
    const pieces = pick(boxes.filter((b) => b.rec && (b.kind === "decor" || b.kind === "landmark") && b.h >= 0.8 && b.T + b.L >= 0.5), WALK_N);
    const crossing = (b, jump) => {
      const px = -b.uz, pz = b.ux, mid = (b.c0 + b.c1) / 2, half = (b.c1 - b.c0) / 2;
      for (const sgn of [1, -1]) {
        const d0 = half + 1.6, x = b.cx + px * (mid + sgn * d0), z = b.cz + pz * (mid + sgn * d0), gx = b.cx + px * (mid - sgn * d0), gz = b.cz + pz * (mid - sgn * d0);
        if (!openAt(x, z, 0.5) || !openAt(gx, gz, 0.5)) continue;
        const side = (xx, zz) => ((xx - b.cx) * px + (zz - b.cz) * pz - mid) * sgn;     // > 0 = the start side
        if (!jump) {
          const w = walkLine(Pmod, mover, GW, { x, y: H(x, z), z }, { x: gx, z: gz }, { tol: 0.5 });
          return { ok: true, crossed: side(w.at[0], w.at[2]) < -half, w };
        }
        // a hop: walk at it, press jump 0.75 m before the board's near face, keep walking; crossed = ends on the far side on the ground
        const a = mover.a; mover.place(x, H(x, z), z);
        // (mover_env's actor predates the landing stagger: a real actor is born with _landT 0 (player.js newActor); undefined would refuse every jump)
        if (a._landT === undefined) a._landT = 0;
        let jumped = false, t = 0;
        while (t < 360) {
          const dx = gx - a.pos.x, dz = gz - a.pos.z;
          if (Math.hypot(dx, dz) < 0.5 && a.onGround) break;
          a.input.yaw = Math.atan2(-dx, -dz); a.input.mz = 1; a.input.mx = 0;
          // (a jump waits for the landing stagger of the placement drop to end: player.js refuses a jump before a._landT, as it does for a player)
          if (!jumped && side(a.pos.x, a.pos.z) < half + 0.45 + 0.75 && a.onGround && GW.t >= (a._landT || 0)) { a.input.jump = true; jumped = true; }
          Pmod.tick(GW, 1 / 60); GW.t += 1 / 60; t++;
        }
        return { ok: true, crossed: side(a.pos.x, a.pos.z) < -half && a.onGround, at: [a.pos.x, a.pos.y, a.pos.z] };
      }
      return { ok: false };
    };
    for (const b of fences) {
      const r = crossing(b, false);
      if (!r.ok) continue;
      walks.fenceTried++;
      if (!r.crossed) walks.fenceBlocked++; else if (walks.fenceCrossedOnWalk.length < 8) walks.fenceCrossedOnWalk.push({ x: b.rec.x, z: b.rec.z, h: b.rec.h, site: b.site });
      const j = crossing(b, true);
      if (!j.ok) continue;
      walks.hopTried++;
      if (j.crossed) walks.hopCrossed++; else if (walks.hopFail.length < 8) walks.hopFail.push({ x: b.rec.x, z: b.rec.z, h: b.rec.h, hop: b.rec.hop, at: j.at && j.at.map(r2) });
    }
    for (const b of pieces) {
      const r = crossing(b, false);
      if (!r.ok) continue;
      walks.pieceTried++;
      if (!r.crossed) walks.pieceBlocked++; else if (walks.pieceCrossed.length < 8) walks.pieceCrossed.push({ k: b.kind, site: b.site, x: b.rec.x, z: b.rec.z, h: b.rec.h, L: b.rec.L, T: b.rec.T });
    }
  }
  // ---------------- reach: every solid fence ring's inside is reachable from outside on the bots' grid ----------------
  let reach = null;
  const FA = M.fencedAreas || null;
  if (DO_REACH && FA && NG && NG.bakeTown) {
    reach = { areas: FA.length, plans: 0, planned: 0, fails: [], walked: 0, walks: 0, walkFails: [], noStart: [], lootInside: 0, byKind: {} };
    const rings = FA.map((A) => {
      let x0, z0, x1, z1;
      if (A.kind === "square") { x0 = A.x - A.F; x1 = A.x + A.F; z0 = A.z - A.F; z1 = A.z + A.F; }
      else { x0 = 1e9; z0 = 1e9; x1 = -1e9; z1 = -1e9; for (const s of A.segs) { x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); z0 = Math.min(z0, s[1], s[3]); z1 = Math.max(z1, s[1], s[3]); } }
      return { A, x0, z0, x1, z1 };
    });
    const opts = { waterY: M.waterY, portals: M.portals };
    if (typeof NG.tallFurniture === "function") opts.noFloor = NG.tallFurniture(M);
    const tb = Date.now();
    const town = NG.bakeTown(M.colliders, M.heightAt, rings.map((r) => ({ minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1 })), opts);
    reach.bakeMs = Date.now() - tb;
    const W = town.world;
    const okPlan = (p, to) => p && p.length && Math.hypot(p[p.length - 1].x - to.x, p[p.length - 1].z - to.z) < 1.6 && Math.abs(p[p.length - 1].y - to.y) < 1.8;
    for (const R of rings) {
      const A = R.A, kb = reach.byKind[A.kind] || (reach.byKind[A.kind] = { areas: 0, goals: 0, ok: 0 });
      kb.areas++;
      const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
      // the start: 5 m outside the middle of the side OPPOSITE the gate (else the other sides), on open ground
      const gate = A.gate || [cx, R.z1];
      const sides = [[cx, R.z0 - 5], [cx, R.z1 + 5], [R.x0 - 5, cz], [R.x1 + 5, cz]].sort((p, q2) => Math.hypot(q2[0] - gate[0], q2[1] - gate[1]) - Math.hypot(p[0] - gate[0], p[1] - gate[1]));
      let st = null;
      for (const s of sides) for (const o of [0, 3, -3, 6, -6, 9, -9]) { if (st) break; const sx = s[0] + (s[0] === cx ? o : 0), sz = s[1] + (s[1] === cz ? o : 0); if (openAt(sx, sz, 0.6)) st = { x: sx, y: H(sx, sz), z: sz }; }
      if (!st) { reach.noStart.push({ kind: A.kind, id: A.id || null, at: [r2(cx), r2(cz)] }); continue; }
      const goals = [];
      for (let x = R.x0 + 1.5; x <= R.x1 - 1.5; x += 3) for (let z = R.z0 + 1.5; z <= R.z1 - 1.5; z += 3) {
        if (!openAt(x, z, 0.6)) continue;
        if (M.houseAt && M.houseAt(x, z)) continue;               // inside a house: the rooms are navtown's job
        goals.push({ x, y: H(x, z), z, what: "open" });
      }
      for (const p of LP) if (p.x > R.x0 && p.x < R.x1 && p.z > R.z0 && p.z < R.z1 && p.y - H(p.x, p.z) < 1.2 && !(M.houseAt && M.houseAt(p.x, p.z))) { goals.push({ x: p.x, y: H(p.x, p.z), z: p.z, what: p.kind }); reach.lootInside++; }
      let walkedOne = false;
      for (const gl of goals) {
        reach.plans++; kb.goals++;
        const p = NG.findPath(W, st.x, st.y, st.z, gl.x, gl.y, gl.z);
        if (okPlan(p, gl)) {
          reach.planned++; kb.ok++;
          if (!walkedOne && gl.what === "open" && Math.hypot(gl.x - cx, gl.z - cz) < Math.max(4, (R.x1 - R.x0) / 3)) {
            walkedOne = true; reach.walks++;
            const f = follow(Pmod, mover, GW, st, p);
            if (f.ok) reach.walked++; else if (reach.walkFails.length < 10) reach.walkFails.push({ kind: A.kind, id: A.id || null, from: [r2(st.x), r2(st.z)], to: [r2(gl.x), r2(gl.z)], why: f.why, at: f.at && f.at.map(r2) });
          }
        } else if (reach.fails.length < 30) reach.fails.push({ kind: A.kind, id: A.id || null, what: gl.what, from: [r2(st.x), r2(st.z)], to: [r2(gl.x), r2(gl.y), r2(gl.z)], why: W.lastFail || "partial path" });
      }
      if (!walkedOne) reach.walkFails.push({ kind: A.kind, id: A.id || null, why: "no central inside goal planned" }), reach.walks++;
    }
  }
  // ================= round 2 (after the independent review): stick / doors / houses / loot clearance + pickup reach / bots at the square rings =================
  const R5 = M.r5Solid || null;
  let stick = null, doors = null, lootClear = null, bots = null;
  if (R5) {
    // ---- stick: how far an r5 collider stands out of the drawn boxes ----
    const frames = [], FC = 4, fgrid = new Map(), fkey = (i, j) => (i + 8192) * 16384 + (j + 8192);
    for (const b of raw) {
      const p = b.geo.attributes.position;
      if (!p || p.count !== 24 || SIGN_IX.some((k) => k < 0)) continue;
      const v = (k) => [p.getX(k), p.getY(k), p.getZ(k)];
      const o = v(SIGN_IX[0]), X = v(SIGN_IX[1]).map((q, i) => q - o[i]), Y = v(SIGN_IX[2]).map((q, i) => q - o[i]), Z = v(SIGN_IX[3]).map((q, i) => q - o[i]);
      const det = X[0] * (Y[1] * Z[2] - Y[2] * Z[1]) - Y[0] * (X[1] * Z[2] - X[2] * Z[1]) + Z[0] * (X[1] * Y[2] - X[2] * Y[1]);
      if (Math.abs(det) < 1e-9) continue;
      // inverse of the column matrix [X Y Z]
      const inv = [
        (Y[1] * Z[2] - Z[1] * Y[2]) / det, (Z[0] * Y[2] - Y[0] * Z[2]) / det, (Y[0] * Z[1] - Z[0] * Y[1]) / det,
        (Z[1] * X[2] - X[1] * Z[2]) / det, (X[0] * Z[2] - Z[0] * X[2]) / det, (Z[0] * X[1] - X[0] * Z[1]) / det,
        (X[1] * Y[2] - Y[1] * X[2]) / det, (Y[0] * X[2] - X[0] * Y[2]) / det, (X[0] * Y[1] - Y[0] * X[1]) / det];
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < 24; k++) { x0 = Math.min(x0, p.getX(k)); x1 = Math.max(x1, p.getX(k)); z0 = Math.min(z0, p.getZ(k)); z1 = Math.max(z1, p.getZ(k)); }
      const f = { o, X, Y, Z, inv };
      frames.push(f);
      for (let i = Math.floor(x0 / FC); i <= Math.floor(x1 / FC); i++) for (let j = Math.floor(z0 / FC); j <= Math.floor(z1 / FC); j++) { const kk = fkey(i, j); if (!fgrid.has(kk)) fgrid.set(kk, []); fgrid.get(kk).push(f); }
    }
    const distBox = (f, x, y, z) => {              // distance from (x, y, z) to the parallelepiped (clamped affine coords: exact for a rectangular box, an upper bound otherwise)
      const dx = x - f.o[0], dy = y - f.o[1], dz = z - f.o[2], I = f.inv;
      const l = [I[0] * dx + I[1] * dy + I[2] * dz, I[3] * dx + I[4] * dy + I[5] * dz, I[6] * dx + I[7] * dy + I[8] * dz].map((t) => Math.min(1, Math.max(0, t)));
      const qx = f.o[0] + f.X[0] * l[0] + f.Y[0] * l[1] + f.Z[0] * l[2], qy = f.o[1] + f.X[1] * l[0] + f.Y[1] * l[1] + f.Z[1] * l[2], qz = f.o[2] + f.X[2] * l[0] + f.Y[2] * l[1] + f.Z[2] * l[2];
      return Math.hypot(x - qx, y - qy, z - qz);
    };
    const nearestDrawn = (x, y, z) => {
      let best = Infinity;
      for (let i = Math.floor((x - 1) / FC); i <= Math.floor((x + 1) / FC); i++) for (let j = Math.floor((z - 1) / FC); j <= Math.floor((z + 1) / FC); j++) {
        const l = fgrid.get(fkey(i, j)); if (!l) continue;
        for (const f of l) { const d = distBox(f, x, y, z); if (d < best) best = d; if (best < 1e-6) return 0; }
      }
      return best;
    };
    stick = { colliders: R5.length, max: 0, over030: 0, ex: [] };
    for (const c of R5) {
      if (c.dead) continue;
      const nx = Math.max(1, Math.ceil((c.maxX - c.minX) / 0.25)), nz = Math.max(1, Math.ceil((c.maxZ - c.minZ) / 0.25)), ny = Math.max(1, Math.ceil((c.maxY - c.minY) / 0.25));
      let worst = 0, at = null;
      const test = (x, y, z) => { if (y < H(x, z) + 0.02) return; const d = nearestDrawn(x, y, z); if (d > worst) { worst = d; at = [x, y, z]; } };
      for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) test(c.minX + (c.maxX - c.minX) * i / nx, c.maxY, c.minZ + (c.maxZ - c.minZ) * k / nz);       // the top face
      for (let j = 0; j < ny; j++) {                                                                                                                     // the four sides
        const y = c.minY + (c.maxY - c.minY) * j / ny;
        for (let i = 0; i <= nx; i++) { test(c.minX + (c.maxX - c.minX) * i / nx, y, c.minZ); test(c.minX + (c.maxX - c.minX) * i / nx, y, c.maxZ); }
        for (let k = 0; k <= nz; k++) { test(c.minX, y, c.minZ + (c.maxZ - c.minZ) * k / nz); test(c.maxX, y, c.minZ + (c.maxZ - c.minZ) * k / nz); }
      }
      if (worst > stick.max) stick.max = worst;
      if (worst > 0.30) { stick.over030++; if (stick.ex.length < 6) stick.ex.push({ c: [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].map(r2), d: r3(worst), at: at.map(r2) }); }
    }
    stick.max = r3(stick.max);
    // ---- doors + house boxes ----
    const R5set = new Set(R5);
    const DOOR_KEEP = 2.0, DOOR_HALF = 1.0;
    doors = { doors: 0, zoneHits: 0, zoneEx: [], houseHits: 0, houseEx: [] };
    const DS = (M.doors || []).filter((d) => d.kind !== "interior" && d.x != null && d.nx != null);
    doors.doors = DS.length;
    for (const d of DS) {
      const ex = d.x + d.nx * DOOR_KEEP, ez = d.z + d.nz * DOOR_KEEP, lx = Math.abs(d.nz) * DOOR_HALF, lz = Math.abs(d.nx) * DOOR_HALF;
      const zx0 = Math.min(d.x, ex) - lx, zx1 = Math.max(d.x, ex) + lx, zz0 = Math.min(d.z, ez) - lz, zz1 = Math.max(d.z, ez) + lz;
      const cs = M.queryCollidersY((zx0 + zx1) / 2, (zz0 + zz1) / 2, Math.max(zx1 - zx0, zz1 - zz0) / 2 + 0.1, d.y + 0.3, d.y + 1.7, q);
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i];
        if (!R5set.has(c)) continue;
        if (c.minX < zx1 && c.maxX > zx0 && c.minZ < zz1 && c.maxZ > zz0) { doors.zoneHits++; if (doors.zoneEx.length < 6) doors.zoneEx.push({ door: [d.kind, r2(d.x), r2(d.y), r2(d.z), d.nx, d.nz], c: [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].map(r2) }); }
      }
    }
    doors.houses = 0;
    for (const Hh of M.houses || []) {
      const a = Hh.aabb; if (!a) continue;
      doors.houses++;
      const cs = M.queryCollidersY((a.min[0] + a.max[0]) / 2, (a.min[2] + a.max[2]) / 2, Math.max(a.max[0] - a.min[0], a.max[2] - a.min[2]) / 2 + 0.5, a.min[1] + 0.3, a.max[1], q);
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i];
        if (!R5set.has(c)) continue;
        const ox = Math.min(c.maxX, a.max[0]) - Math.max(c.minX, a.min[0]), oz = Math.min(c.maxZ, a.max[2]) - Math.max(c.minZ, a.min[2]);
        if (ox > 0.05 && oz > 0.05) { doors.houseHits++; if (doors.houseEx.length < 6) doors.houseEx.push({ house: [a.min[0], a.min[2], a.max[0], a.max[2]].map(r2), c: [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].map(r2), ox: r2(ox), oz: r2(oz) }); }
      }
    }
    // ---- loot clearance + pickup reach ----
    lootClear = { points: 0, minClear: null, under045: 0, ex: [], near15: 0, reachOk: 0, reachFail: [], stats: M.lootClear || null };
    const LQ = [];
    const clearOf = (x, y, z, r) => {             // the nearest r5 collider's horizontal distance within r at the band, or Infinity
      const cs = M.queryCollidersY(x, z, r, y - 0.3, y + 0.5, LQ);
      let best = Infinity;
      for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (!R5set.has(c) || c.dead) continue; const d = Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ)); if (d < best) best = d; }
      return best;
    };
    const standOK = (x, z) => { const g = H(x, z); if (!(g > M.waterY + 0.1)) return null; const cs = M.queryCollidersY(x, z, 0.45, g + 0.35, g + 1.75, LQ); for (let i = 0; i < cs.length; i++) if (!cs[i].dead) return null; return g; };
    for (const p of LP) {
      if (p.house != null) continue;
      lootClear.points++;
      const d = clearOf(p.x, p.y, p.z, 1.6);
      if (lootClear.minClear === null || d < lootClear.minClear) lootClear.minClear = d;
      if (d < 0.45) { lootClear.under045++; if (lootClear.ex.length < 8) lootClear.ex.push({ p: [r2(p.x), r2(p.y), r2(p.z)], kind: p.kind, d: r3(d) }); }
      if (d <= 1.5) {
        lootClear.near15++;
        let ok = false;
        const cands = [[p.x, p.z]];
        for (const rr of [0.5, 1.0]) for (let k = 0; k < 16; k++) cands.push([p.x + Math.cos(k * Math.PI / 8) * rr, p.z + Math.sin(k * Math.PI / 8) * rr]);
        for (const [x, z] of cands) {
          const g = standOK(x, z); if (g == null) continue;
          const cs = M.queryColliders((x + p.x) / 2, (z + p.z) / 2, Math.hypot(x - p.x, z - p.z) / 2 + 0.6);
          if (cs && cs.length && K.segmentColliders(x, g + 1.2, z, p.x, p.y, p.z, cs)) continue;
          ok = true; break;
        }
        if (ok) lootClear.reachOk++; else if (lootClear.reachFail.length < 8) lootClear.reachFail.push({ p: [r2(p.x), r2(p.y), r2(p.z)], kind: p.kind, d: r3(d) });
      }
    }
    lootClear.minClear = lootClear.minClear === null ? null : r3(Math.min(99, lootClear.minClear));
    // ---- bots at the square rings (paddocks, fields): the real planner + the real mover, in and out ----
    if (BOTS && Pmod && FA) {
      if (!GW) { GW = await makeGameW(E, Pmod, M, seed); mover = makeMover(GW, E.THREE); }
      const D = BOTS.debugNav();
      bots = { rings: 0, trials: 0, ok: 0, fails: [], noStart: 0, plans: 0 };
      const skyOpen = (x, z) => { const g = H(x, z); const cs = M.queryCollidersY(x, z, 0.6, g + 1.85, g + 12, LQ); for (let i = 0; i < cs.length; i++) if (!cs[i].dead) return false; return true; };
      const pickNear = (tx, tz, inside, R) => {    // the open, roof-free ground point nearest (tx, tz) on the wanted side of the ring
        let best = null, bd = Infinity;
        for (let dx = -6; dx <= 6; dx += 0.75) for (let dz = -6; dz <= 6; dz += 0.75) {
          const x = tx + dx, z = tz + dz, inR = x > R.x0 + 0.9 && x < R.x1 - 0.9 && z > R.z0 + 0.9 && z < R.z1 - 0.9, outR = x < R.x0 - 0.9 || x > R.x1 + 0.9 || z < R.z0 - 0.9 || z > R.z1 + 0.9;
          if (inside ? !inR : !outR) continue;
          const d = Math.hypot(dx, dz); if (d >= bd) continue;
          if (!openAt(x, z, 0.6) || !skyOpen(x, z) || (M.houseAt && M.houseAt(x, z))) continue;
          bd = d; best = { x, y: H(x, z), z };
        }
        return best;
      };
      const botWalk = (st, gl) => {               // plan with the game's planner from where the walker stands, follow, re-plan; <= 10 plans
        const a = mover.a; mover.place(st.x, st.y, st.z);
        for (let k = 0; k < 10; k++) {
          if (Math.hypot(a.pos.x - gl.x, a.pos.z - gl.z) < 1.0 && Math.abs(a.pos.y - gl.y) < 1.5) return { ok: true, plans: k };
          const p = D.findPathGame(GW, a.pos.x, a.pos.y, a.pos.z, gl.x, gl.z, gl.y);
          bots.plans++;
          if (!p || !p.length) return { ok: false, why: "no plan", plans: k + 1, at: [a.pos.x, a.pos.y, a.pos.z].map(r2) };
          const here = { x: a.pos.x, y: a.pos.y, z: a.pos.z };
          const f = follow(Pmod, mover, GW, here, p);
          if (!f.ok && f.why !== "stuck") return { ok: false, why: f.why, plans: k + 1, at: f.at && f.at.map(r2) };
          if (!f.ok && Math.hypot(a.pos.x - here.x, a.pos.z - here.z) < 0.5) return { ok: false, why: "stuck", plans: k + 1, at: f.at && f.at.map(r2) };
        }
        const ok = Math.hypot(a.pos.x - gl.x, a.pos.z - gl.z) < 1.0;
        return { ok, why: ok ? null : "10 plans", plans: 10, at: [a.pos.x, a.pos.y, a.pos.z].map(r2) };
      };
      for (const A of FA) {
        if (A.kind !== "square") continue;
        bots.rings++;
        const R = { x0: A.x - A.F, x1: A.x + A.F, z0: A.z - A.F, z1: A.z + A.F };
        // the gate is on +Z: inside near the -Z side, outside 5 m past the -Z side (the walker has to go round)
        const inP = pickNear(A.x, R.z0 + 2.5, true, R), outP = pickNear(A.x, R.z0 - 5, false, R);
        if (!inP || !outP) { bots.noStart++; bots.fails.push({ ring: [r2(A.x), r2(A.z), A.F], why: "no open start", inP: !!inP, outP: !!outP }); continue; }
        for (const [st, gl, dir] of [[inP, outP, "out"], [outP, inP, "in"]]) {
          bots.trials++;
          const r = botWalk(st, gl);
          if (r.ok) bots.ok++; else if (bots.fails.length < 10) bots.fails.push({ ring: [r2(A.x), r2(A.z), A.F], dir, why: r.why, plans: r.plans, at: r.at, from: [r2(st.x), r2(st.z)], to: [r2(gl.x), r2(gl.z)] });
        }
      }
    }
  }

  // ---- (W10 furn fix5) bots in the huts (maps.js hut(): a roof slab (w + 0.6) x 0.3 x (d + 0.6) over a 1.4 m door lintel on its +Z side; outside the towns' nav grid) ----
  // A bot inside, its goal 300 m off (8 headings), on a REPEAT loop-breaker trip (its first 5 s ago): bots.js debugNav().trapBreak picks the break-out goal; the real
  // mover walks it as the game commits to it (TRAP_ESC_S); an escape that stalls INSIDE the hut is a break-out goal through a wall (probe_match --sweep ashgrid
  // seed 5, s20: 7 stuck episodes). Then the game's planner re-plans from where the walker stands (<= 10 plans) until it is out.
  let huts = null;
  if (BOTS && Pmod && typeof BOTS.debugNav === "function" && typeof BOTS.debugNav().trapBreak === "function") {
    if (!GW) { GW = await makeGameW(E, Pmod, M, seed); mover = makeMover(GW, E.THREE); }
    const D = BOTS.debugNav(), a = mover.a;
    huts = { huts: 0, trials: 0, escapes: 0, stalls: 0, left: 0, fails: [] };
    const HL = [];
    for (const c of M.colliders) {
      if (c.kind === "ramp" || Math.abs(c.maxY - c.minY - 0.3) > 0.02) continue;
      const w = c.maxX - c.minX - 0.6, d = c.maxZ - c.minZ - 0.6;
      if (w < 4.3 || w > 10.2 || d < 3.8 || d > 8.2) continue;
      const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2, y0 = (c.minY + c.maxY) / 2 - 3.35;
      if (!M.colliders.some((q) => Math.abs((q.minX + q.maxX) / 2 - x) < 0.05 && Math.abs((q.minZ + q.maxZ) / 2 - (z + d / 2)) < 0.05 && Math.abs(q.maxX - q.minX - 1.4) < 0.05 && Math.abs(q.maxY - q.minY - 0.8) < 0.05)) continue;
      HL.push({ x, z, w, d, y0 });
    }
    huts.huts = HL.length;
    for (const h of HL) {
      const inside = () => Math.abs(a.pos.x - h.x) < h.w / 2 + 0.2 && Math.abs(a.pos.z - h.z) < h.d / 2 + 0.2;
      const ix = h.w / 2 - 0.675, iz = h.d / 2 - 0.675;          // 0.5 m off the walls' inner faces (wall 0.35 m thick)
      const starts = [[h.x, h.z], [h.x - ix, h.z - iz], [h.x + ix, h.z - iz], [h.x - ix * 0.4, h.z - iz], [h.x + ix * 0.4, h.z - iz]];
      for (const [sx, sz] of starts) for (let k = 0; k < 8; k++) {
        const ang = k * Math.PI / 4, gx = sx + Math.sin(ang) * 300, gz = sz + Math.cos(ang) * 300;
        mover.place(sx, Math.max(H(sx, sz), h.y0) + 0.02, sz);
        for (let t = 0; t < 10; t++) { Pmod.tick(GW, 1 / 60); GW.t += 1 / 60; }
        a.hp = 100; a.input.yaw = Math.atan2(-(gx - a.pos.x), -(gz - a.pos.z));
        const bb = { moveTo: { x: gx, z: gz }, trapLastT: GW.t - 5, trapN: 1, lootId: null, path: null, pathGoal: null, progGoal: null, stuckT: 0, escUntil: -99, escX: 0, escZ: 0, nextPathT: 0 };
        D.trapBreak(GW, { actor: a, bb, state: "ROTATE" });
        huts.trials++;
        let stall = false;
        if (bb.path && bb.path.length && GW.t < bb.escUntil) {
          huts.escapes++;
          const f = follow(Pmod, mover, GW, { x: a.pos.x, y: a.pos.y, z: a.pos.z }, bb.path);
          if (!f.ok && inside()) { stall = true; huts.stalls++; }
        }
        let out = !inside();
        for (let n = 0; n < 10 && !out; n++) {
          const p = D.findPathGame(GW, a.pos.x, a.pos.y, a.pos.z, gx, gz, undefined);
          if (!p || !p.length) break;
          const here = { x: a.pos.x, y: a.pos.y, z: a.pos.z };
          const f = follow(Pmod, mover, GW, here, p);
          out = !inside();
          if (!f.ok && Math.hypot(a.pos.x - here.x, a.pos.z - here.z) < 0.3) break;
        }
        if (out) huts.left++;
        if ((stall || !out) && huts.fails.length < 10) huts.fails.push({ hut: [r2(h.x), r2(h.z), r2(h.w), r2(h.d)], from: [r2(sx), r2(sz)], heading: k, stall, out, esc: bb.path ? bb.path.map((q) => [r2(q.x), r2(q.z)]) : null, at: [r2(a.pos.x), r2(a.pos.z)] });
      }
    }
  }
  console.warn = w0; console.log = l0;
  const cnt = {};
  for (const o of list) cnt[o.k] = (cnt[o.k] || 0) + 1;
  results.push({ map: mapId, seed, colliders: M.colliders.length, boxesRecorded: raw.length, standing: list.length, standingByKind: cnt, fencedAreas: FA ? FA.length : null,
                 fencedByKind: FA ? FA.reduce((m, a) => ((m[a.kind] = (m[a.kind] || 0) + 1), m), {}) : null, loot: LP.length,
                 msBuild: tBuild, ms: Date.now() - t0, list, bullets: bul, lootIn, query, walks, reach,
                 r5: R5 ? R5.length : null, fenceStats: M.fenceStats || null, stick, doors, lootClear, bots, huts });
  process.stderr.write(`wallsolid_node ${mapId} s${seed}: colliders ${M.colliders.length}, standing ${list.length} (${JSON.stringify(cnt)}), bullets ${bul.through}/${bul.shots} through, lootIn ${lootIn.length}, walks ${walks ? `${walks.fenceBlocked}/${walks.fenceTried} fence blocked, hop ${walks.hopCrossed}/${walks.hopTried}, pieces ${walks.pieceBlocked}/${walks.pieceTried}` : "-"}, reach ${reach ? `${reach.planned}/${reach.plans} planned, ${reach.walked}/${reach.walks} walked` : "-"}, query p95 scanned ${query.scannedP95} returned ${query.returnedP95}${R5 ? `, r5 ${R5.length}, stick max ${stick.max}, door-zone ${doors.zoneHits}, in-house ${doors.houseHits}, loot min clear ${lootClear.minClear} (<0.45: ${lootClear.under045}), reach ${lootClear.reachOk}/${lootClear.near15}, bots ${bots ? bots.ok + "/" + bots.trials : "-"}, huts ${huts ? `${huts.huts} huts, ${huts.left}/${huts.trials} out, ${huts.stalls} escapes stalled` : "-"}, fences ${JSON.stringify(M.fenceStats)}` : ""}, ${Date.now() - t0} ms\n`);
  try { M.dispose && M.dispose(); } catch (e) { /* */ }
}
const txt = JSON.stringify({ root: ROOT, maps: MAPS, seeds: SEEDS, results });
if (OUT) fs.writeFileSync(OUT, txt); else process.stdout.write(txt);
process.exit(0);
