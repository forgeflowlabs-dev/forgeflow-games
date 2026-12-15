// Understone v4.3 - jump fairness of dungeon structures (see dungeon_jumps.mjs for the model + what it proves).
//   node selftest_dungeon_jumps.mjs                 40 seeds x {2100, 3400, 5000}
//   DUNGEON_QUICK=1 node selftest_dungeon_jumps.mjs 8 / 8 / 3 seeds (what selftest.mjs runs)
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const t = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.error(`  FAIL: ${name} ${extra}`); } };
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
if (typeof globalThis.window === 'undefined' || typeof globalThis.window.addEventListener !== 'function') globalThis.window = new EventTarget();
const mem = new Map();
if (!globalThis.localStorage) globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
if (typeof globalThis.btoa === 'undefined') { globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64'); globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary'); }

const { World, T, TILES } = await imp('js/world/world.js');
const { generateWorld } = await imp('js/world/worldgen.js');
const { PHYS } = await imp('js/config.js');
const { initInput, consumeTick } = await imp('js/core/input.js');
const { Player } = await imp('js/entities/player.js');
const { makeJumpAudit } = await imp('dungeon_jumps.mjs');
initInput(Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 0, top: 0 }) }));
const key = (code, down) => { const e = new Event(down ? 'keydown' : 'keyup'); e.code = code; window.dispatchEvent(e); };
const QUICK = !!process.env.DUNGEON_QUICK;
const SEEDS = QUICK ? { 2100: 8, 3400: 8, 5000: 3 } : { 2100: 40, 3400: 40, 5000: 40 };
const seedOf = (i, width) => 1000 + i * 7919 + width;
const J = makeJumpAudit({ PHYS, TILES, T });

// ---- [J0] calibration: the kinematic model matches the REAL Player (real key events, real tick) ------------------------------------------
console.log('[J0] model vs real Player physics');
const FY = 300;   // deep enough to be out of the sky low-gravity band (player.js halves gravity high up)
const flat = (mod) => { const W = 80, H = 360, w = new World(W, H, 1); for (let x = 0; x < W; x++) for (let y = FY; y < H; y++) w.tiles[y * W + x] = T.stone; mod?.(w, W); return w; };
const realTry = (w, hold = true) => {   // stand at x=40, hold Space + D for 90 ticks, report the highest feet row reached at the end and the farthest landing
  const p = new Player(w); const g = { tick: 0, inventory: null, npcs: { npcs: [] }, enemies: [] };
  p.px = 40 * 16 + 1; p.py = FY * 16 - p.h; p.ppx = p.px; p.ppy = p.py; p.fallStartTy = FY - 3;
  const run = (n) => { for (let i = 0; i < n; i++) { p.tick(g); g.tick++; consumeTick(); } };
  run(10); key('KeyD', true); key('Space', true); run(95); key('Space', false); key('KeyD', false); run(60);
  return { feetRow: Math.round((p.py + p.h) / 16), x: Math.floor((p.px + p.w / 2) / 16) };
};
let realRise = 0, realGap = 0;
for (let r = 1; r <= 9; r++) { const w = flat((w, W) => { for (let x = 44; x < 60; x++) for (let y = FY - r; y < FY; y++) w.tiles[y * W + x] = T.stone; }); const o = realTry(w); if (o.feetRow === FY - r && o.x >= 44) realRise = r; }
for (let gp = 1; gp <= 14; gp++) { const w = flat((w, W) => { for (let x = 41; x < 41 + gp; x++) for (let y = FY; y < 360; y++) w.tiles[y * W + x] = T.air; }); const o = realTry(w); if (o.feetRow === FY && o.x >= 41 + gp) realGap = gp; }
const base = J.probe('base'), margin = J.probe('margin');
console.log(`      real Player: max rise ${realRise} tiles, max flat gap ${realGap} tiles | model base: ${base.rise} / ${base.gap} | model margin profile: ${margin.rise} / ${margin.gap}`);
t('model max rise (base) is within 1 tile of the real Player and never above it', base.rise <= realRise && realRise - base.rise <= 1, `real=${realRise} model=${base.rise}`);
t('model max gap (base) is within 1 tile of the real Player and never above it', base.gap <= realGap && realGap - base.gap <= 1, `real=${realGap} model=${base.gap}`);
t('the margin profile is weaker than base (<= base in both) and still jumps >= 4 tiles up and >= 4 tiles across (real max is 5 / 5)', margin.rise <= base.rise && margin.gap <= base.gap && margin.rise >= 4 && margin.gap >= 4, `rise=${margin.rise} gap=${margin.gap}`);

// ---- [J1] every structure on every seed: all chests + plates reachable by the margin profile with no digging ---------------------------------
console.log('[J1] jump fairness sweep');
const ms = [];
for (const width of Object.keys(SEEDS).map(Number)) {
  let n = 0, bad = []; const t0 = performance.now(); let structs = 0;
  for (let i = 0; i < SEEDS[width]; i++) {
    const seed = seedOf(i, width), world = new World(width, 600, seed); generateWorld(world, () => {});
    for (const d of world.structures.dungeons ?? []) { structs++; const r = J.auditStructure(world, d, 'margin'); if (r.missing.length) bad.push(`seed ${seed}: ${r.missing.join(', ')}`); n++; }
  }
  ms.push(performance.now() - t0);
  t(`${width} wide x ${SEEDS[width]} seeds: every chest + plate of all ${structs} structures is reachable by walking/jumping/falling alone (margin profile, no digging, no run-up)`, bad.length === 0, bad.slice(0, 6).join(' | '));
}
// ---- [J2] spike beds must be hop-able: live play (3-wide bed, 2026-12-09) showed a bed of n tiles needs 4.34 - (n + 0.875) tiles of takeoff window; spike tiles hurt over their full height, so a running jump over even a 2-wide bed leaves ~0.2 tiles: beds wider than 1 need a ledge 2 tiles above
console.log('[J2] spike-bed width');
{
  let beds = 0, wide = [];
  for (let i = 0; i < (QUICK ? 6 : 20); i++) {
    const seed = seedOf(i, 3400), world = new World(3400, 600, seed); generateWorld(world, () => {});
    for (const d of world.structures.dungeons ?? []) {
      for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) {
        if (world.tiles[y * world.w + x] !== T.rustSpikes || (x > d.x && world.tiles[y * world.w + x - 1] === T.rustSpikes)) continue;
        let n = 1; while (world.tiles[y * world.w + x + n] === T.rustSpikes) n++;
        beds++; let ledge = true; for (let k = 0; k < n; k++) if (world.tiles[(y - 2) * world.w + x + k] !== T.platform) ledge = false;
        if (n > 1 && !ledge) wide.push(`seed ${seed} ${d.kind} bed ${n} wide with no ledge 2 tiles above`);
      }
    }
  }
  t(`all ${beds} spike beds (non-mine) are 1 wide or have a ledge 2 tiles above`, beds > 0 && wide.length === 0, wide.slice(0, 5).join(' | '));
}
console.log(`\nselftest_dungeon_jumps: ${pass} passed, ${fail} failed`);
export const jumpsResult = { pass, fail };
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(fail ? 1 : 0);
