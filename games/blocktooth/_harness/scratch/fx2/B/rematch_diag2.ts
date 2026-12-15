// Lane B scratch: case 12 with the CURRENT probe avoider (copied verbatim from probe_gatekeepers.ts lines 810-870).
//   node _harness/scratch/fx2/B/rematch_diag2.ts [gate] [titan] [seed] [biome]
import type { BossState, GateId, TitanId, TitanInput, World, BiomeId } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, GATE_IDS } from '../../../../src/core/types.ts';
import { RANKS, SIM_HZ, SMASH_SLOW } from '../../../../src/core/config.ts';
import * as world from '../../../../src/core/world.ts';
import * as draft from '../../../../src/upgrades/draft.ts';
import * as bot from '../../../bot.ts';
import * as titansim from '../../../../src/titans/titansim.ts';
import * as endless from '../../../../src/meta/endless.ts';
import * as bosses from '../../../../src/ai/bosses/index.ts';
import * as citysim from '../../../../src/city/citysim.ts';
const M = { bosses, citysim };
interface AvoidState { hx: number; hz: number; nextT: number; slowT: number; barX: number; barZ: number; barT: number }
function newAvoid(): AvoidState { return { hx: 0, hz: 0, nextT: -1, slowT: 0, barX: 0, barZ: 0, barT: -1 }; }
const AVOID_REPLAN_S = 0.25, AVOID_LOOK_S = 3, AVOID_HEADINGS = 16, AVOID_ROOM_H = 8;
const avBuf: number[] = [];
/** Free straight run (m) from the titan along (fx, fz) up to len, and the extra seconds lost plowing on it. */
function titanRun(w: World, fx: number, fz: number, len: number, walk: number): [number, number] {
  const T = w.titan, c = w.city, Bd = c.bounds;
  const R = 0.85 * Math.max(0.5, T.radius || 0.42 * T.height);
  const canFlat = RANKS[Math.max(0, Math.min(4, T.rank))].canFlatten;
  const step = Math.max(0.5, 0.5 * R);
  let plow = 0;
  for (let s = step; s <= len + 1e-9; s += step) {
    const px = T.x + fx * s, pz = T.z + fz * s;
    // the titan's centre is clamped to the bounds: a step that leaves them ends the run (sliding along an edge is fine)
    if (px < Bd.minX || px > Bd.maxX || pz < Bd.minZ || pz > Bd.maxZ) return [Math.max(0, s - step), plow];
    avBuf.length = 0;
    M.citysim.buildingsInRect(c, px - R, pz - R, px + R, pz + R, avBuf);
    let hitPlow = false;
    for (let i = 0; i < avBuf.length; i++) {
      const bd = c.buildings[avBuf[i]];
      if (!bd || bd.collapsed || !(bd.alive > 0)) continue;
      const qx = Math.max(bd.x - bd.w / 2, Math.min(px, bd.x + bd.w / 2)), qz = Math.max(bd.z - bd.d / 2, Math.min(pz, bd.z + bd.d / 2));
      if (Math.hypot(px - qx, pz - qz) > R) continue;
      if (bd.tier > canFlat) return [Math.max(0, s - step), plow];
      hitPlow = true;
    }
    if (hitPlow) plow += (step / walk) * (1 / SMASH_SLOW - 1);
  }
  return [len, plow];
}
function avoidInput(w: World, b: BossState, st: AvoidState): TitanInput {
  const T = w.titan;
  T.stats.damage = 0; T.stats.smashDamage = 0;
  const walk = Math.max(0.1, M.bosses.titanWalk(w));
  // blocked on the commanded heading: bar it for 2 s
  const sp = Math.hypot(T.vx, T.vz);
  if (st.hx !== 0 || st.hz !== 0) {
    st.slowT = sp < 0.25 * walk ? st.slowT + w.dt : 0;
    if (st.slowT >= 0.5) { st.barX = st.hx; st.barZ = st.hz; st.barT = w.t + 2; st.slowT = 0; st.nextT = -1; }
  }
  if (w.t >= st.nextT) {
    st.nextT = w.t + AVOID_REPLAN_S;
    const d0 = Math.hypot(T.x - b.x, T.z - b.z);
    let best = -Infinity, bx = 0, bz = 0;
    for (let k = 0; k < AVOID_HEADINGS; k++) {
      const a = (k * 2 * Math.PI) / AVOID_HEADINGS, fx = Math.sin(a), fz = Math.cos(a);
      if (w.t < st.barT && fx * st.barX + fz * st.barZ > 0.92) continue;
      const [run, plow] = titanRun(w, fx, fz, AVOID_LOOK_S * walk, walk);
      // time left after the plow slowdown → the distance actually covered in AVOID_LOOK_S
      const cover = Math.min(run, Math.max(0, AVOID_LOOK_S - plow) * walk);
      const ex = T.x + fx * cover, ez = T.z + fz * cover;
      // a runner keeps ROOM: an end point near a map edge (inside AVOID_ROOM_H × H, per axis) scores down, so it
      // leaves an edge road for an inward street and turns before a corner instead of running into it with the rig behind
      const Bd = w.city.bounds, C = AVOID_ROOM_H * T.height;
      const roomX = Math.min(ex - Bd.minX, Bd.maxX - ex), roomZ = Math.min(ez - Bd.minZ, Bd.maxZ - ez);
      let sc = Math.hypot(ex - b.x, ez - b.z) - d0 - 0.7 * (Math.max(0, C - roomX) + Math.max(0, C - roomZ));
      if (fx * st.hx + fz * st.hz > 0.98) sc += 0.3 * T.height;
      if (sc > best) { best = sc; bx = fx; bz = fz; }
    }
    if (best === -Infinity) { bx = T.x - b.x; bz = T.z - b.z; const m = Math.hypot(bx, bz) || 1; bx /= m; bz /= m; }
    st.hx = bx; st.hz = bz;
  }
  return { mx: st.hx, mz: st.hz, ability: false, abilityHeld: false, dash: false };
}
const gate = (process.argv[2] ?? 'switchboard5') as GateId;
const titan = (process.argv[3] ?? 'molo') as TitanId;
const seed = Number(process.argv[4] ?? 1337);
const biome = (process.argv[5] ?? 'grideast') as BiomeId;
const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
function drafts(w: World): void {
  let g = 0;
  while (draft.hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    draft.pickUpgrade(w, bot.botPickUpgrade(w, o));
  }
}
const w = world.createWorld({ titan, biome, seed, meta: { ...EMPTY_RUN_META, unlocked: [] } });
w.cheats.god = true; w.cheats.noSpawns = true;
w.gates.unlocked = 4;
for (let g = 0; g < 200 && w.titan.level < 36; g++) { titansim.gainGrowth(w, 1); drafts(w); }
for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
for (const e of w.enemies) e.alive = false;
w.enemies.length = 0;
w.gates.finaleDone = true; w.gates.mainKillT = w.t;
w.run.result = 'clear';
if (!endless.continueEndless(w)) throw new Error('no endless');
w.gates.rematchSeq = 2 * GATE_IDS.indexOf(gate);
w.endless!.nextBossT = w.t;
for (let i = 0; i < 5 && !(w.boss && w.boss.alive); i++) world.stepWorld(w, NO);
const b = w.boss!;
w.cheats.noSpawns = false;
const ast = newAvoid();
while (b.introT > 0 && b.alive) world.stepWorld(w, avoidInput(w, b, ast));
const H = bosses.bossH(w, b);
console.log(`${b.id} slot ${b.slot}; walk ${(bosses.titanWalk(w) / H).toFixed(2)} H/s; d at intro end ${(Math.hypot(b.x - w.titan.x, b.z - w.titan.z) / H).toFixed(2)} H`);
const x0 = b.x, z0 = b.z, tx0 = w.titan.x, tz0 = w.titan.z;
let maxD = 0, maxT = 0;
for (let i = 0; i < 10 * SIM_HZ && b.alive; i++) {
  world.stepWorld(w, avoidInput(w, b, ast));
  if (w.events.some((e) => e.type === 'gateReposition')) { console.log(`REPOSITION at +${(i / SIM_HZ).toFixed(1)}`); break; }
  maxD = Math.max(maxD, Math.hypot(b.x - x0, b.z - z0));
  maxT = Math.max(maxT, Math.hypot(w.titan.x - tx0, w.titan.z - tz0));
  if (process.env.Q) continue;
  if (i % (SIM_HZ / 2) === 0) {
    const T = w.titan, dx = T.x - b.x, dz = T.z - b.z, m = Math.hypot(dx, dz);
    const vr = (T.vx * dx + T.vz * dz) / m / H, v = Math.hypot(T.vx, T.vz) / H;
    console.log(`t+${(i / SIM_HZ).toFixed(1)} d ${(m / H).toFixed(2)} moved ${(maxD / H).toFixed(2)} atk ${b.attack} mode ${b.data.mode ?? '-'} fleeT ${(b.data.fleeT ?? 0).toFixed(2)} vr ${vr.toFixed(2)} v ${v.toFixed(2)} rig ${((b.data.speed ?? 0) / H).toFixed(2)} cd ${b.cd.toFixed(2)}`);
  }
}
console.log(`${gate} ${titan} ${biome} ${seed}: rig moved ${(maxD / H).toFixed(2)} H in 10 s; titan moved ${(maxT / H).toFixed(2)} H`);
