// Lane B scratch (fx2): HOLD MUSIC vs a 0.35 s no-dash walker. SWITCHBOARD-5 at home (Size III, LV 27), planted,
// P2 / P3, the titan facing the base at 1.69–2.35 H; the rig's decision clock is released until it picks HOLD MUSIC
// (P3: the once-per-cycle signature; P2: re-rolled until the weighted pick is HOLD MUSIC). Players:
//   IGNORE  stands                                   → must be HIT
//   RADIAL  0.35 s, then straight away from the base  → must ESCAPE
//   KEYS8   0.35 s, then the radial direction snapped to the 8 key directions (probe case 6c's walker) → reported
//   node _harness/scratch/fx2/B/hm_walker.ts
import type { TitanInput, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, TITAN_IDS } from '../../../../src/core/types.ts';
import { RANKS, RANK_LEVELS, SIM_HZ } from '../../../../src/core/config.ts';
import * as world from '../../../../src/core/world.ts';
import * as draft from '../../../../src/upgrades/draft.ts';
import * as bot from '../../../bot.ts';
import * as titansim from '../../../../src/titans/titansim.ts';
import * as bosses from '../../../../src/ai/bosses/index.ts';

const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
const C = Math.SQRT1_2;
function keys(dx: number, dz: number): [number, number] {
  const m = Math.hypot(dx, dz); if (m < 1e-9) return [0, 0];
  dx /= m; dz /= m;
  const ix0 = C * dx - C * dz, iy0 = -C * dx - C * dz;
  const ix = ix0 > 0.38 ? 1 : ix0 < -0.38 ? -1 : 0, iy = iy0 > 0.38 ? 1 : iy0 < -0.38 ? -1 : 0;
  if (!ix && !iy) return [-C, -C];
  const mx = C * ix - C * iy, mz = -C * ix - C * iy, l = Math.hypot(mx, mz);
  return [mx / l, mz / l];
}
function drafts(w: World): void {
  let g = 0;
  while (draft.hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    draft.pickUpgrade(w, bot.botPickUpgrade(w, o));
  }
}
type Pol = 'IGNORE' | 'RADIAL' | 'KEYS8';
function trial(titan: string, seed: number, phase: 2 | 3, dH: number, ang: number, pol: Pol): { hit: boolean; wu: number; d0: number } | null {
  const w = world.createWorld({ titan: titan as never, biome: 'grideast', seed, meta: { ...EMPTY_RUN_META, unlocked: [] } });
  w.cheats.god = true; w.cheats.noSpawns = true; w.gates.unlocked = 2;
  for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[3] - 1; g++) { titansim.gainGrowth(w, 1); drafts(w); }
  for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
  titansim.gainGrowth(w, 1); drafts(w);
  w.cheats.noSpawns = false;
  for (let i = 0; i < 10 * SIM_HZ && !(w.boss && w.boss.alive); i++) world.stepWorld(w, NO);
  w.cheats.noSpawns = true;
  const b = w.boss!, T = w.titan;
  while (b.introT > 0) world.stepWorld(w, NO);
  for (const e of w.enemies) e.alive = false;
  w.enemies.length = 0;
  b.hp = b.maxHp * (phase === 2 ? 0.5 : 0.2);
  for (let i = 0; i < 4 * SIM_HZ && (b.phase !== phase || b.attack || b.data.mode !== 0); i++) world.stepWorld(w, NO);
  const H = bosses.bossH(w, b);
  b.data.putDue = 0; b.data.putT = 99; b.data.campT = 0; b.data.lastRelocT = w.t; b.data.farT = 0;
  let tg0 = -1, tgT = 0, wu = NaN, hit = false, fired = false, d0 = NaN;
  for (let tries = 0; tries < 40 && tg0 < 0; tries++) {
    const a = b.heading + ang;
    T.x = b.x + Math.sin(a) * dH * H; T.z = b.z + Math.cos(a) * dH * H; T.vx = 0; T.vz = 0;
    T.heading = Math.atan2(b.x - T.x, b.z - T.z);
    if (phase === 3) b.data.holdDue = 1;
    b.cd = 0;
    world.stepWorld(w, NO);
    const tg = w.telegraphs.find((q) => q.owner === 'boss' && q.tag === 'holdMusic' && q.alive && !q.fired);
    if (tg) { tg0 = tg.id; wu = tg.windup; tgT = w.t; d0 = Math.hypot(T.x - b.x, T.z - b.z) / H; break; }
    // another pick (CALL-IN): let it finish, clear its tells, try again
    for (let i = 0; i < 6 * SIM_HZ && b.attack; i++) world.stepWorld(w, NO);
    for (const q of w.telegraphs) q.alive = false;
    b.data.putDue = 0; b.data.putT = 99; b.data.campT = 0; b.data.lastRelocT = w.t;
  }
  if (tg0 < 0) return null;
  const bx = b.x, bz = b.z;
  if (process.env.DBG) {
    const ux = T.x - bx, uz = T.z - bz, m = Math.hypot(ux, uz);
    console.log(`walk ${(bosses.titanWalk(w) / H).toFixed(3)} H/s · escapeWalk radial ${(bosses.escapeWalk(w, b, 0.8 * H, ux / m, uz / m) / H).toFixed(3)} H/s · fairLoss ${bosses.fairLossS(w).toFixed(3)} s · rank ${T.rank} · moveSpeed ${T.stats.moveSpeed}`);
  }
  for (let i = 0; i < 4 * SIM_HZ && !fired; i++) {
    let inp = NO;
    if (pol !== 'IGNORE' && w.t - tgT >= 0.35 - 1e-9) {
      const dx = T.x - bx, dz = T.z - bz, m = Math.hypot(dx, dz) || 1;
      if (pol === 'RADIAL') inp = { mx: dx / m, mz: dz / m, ability: false, abilityHeld: false, dash: false };
      else { const [kx, kz] = keys(dx, dz); inp = { mx: kx, mz: kz, ability: false, abilityHeld: false, dash: false }; }
    }
    world.stepWorld(w, inp);
    for (const e of w.events) if (e.type === 'telegraphFire' && e.id === tg0) { fired = true; hit = e.hit; }
    if (process.env.DBG && i % 3 === 0) console.log(`  t ${(w.t - tgT).toFixed(2)} d ${(Math.hypot(T.x - bx, T.z - bz) / H).toFixed(2)} H v ${(Math.hypot(T.vx, T.vz) / H).toFixed(2)} H/s  in ${inp.mx.toFixed(2)},${inp.mz.toFixed(2)} fired ${fired} hit ${hit} rig moved ${(Math.hypot(b.x - bx, b.z - bz) / H).toFixed(2)} plowT ${((T.kit as any).sim_plowT ?? -1).toFixed(2)} hd ${(T.heading*180/Math.PI).toFixed(0)} in-hd ${(Math.atan2(inp.mx, inp.mz)*180/Math.PI).toFixed(0)} slowT ${T.slowT.toFixed(2)} vdir ${(Math.atan2(T.vx, T.vz)*180/Math.PI).toFixed(0)} near ${w.city.buildings.filter((q) => !q.collapsed && q.alive > 0).map((q) => ({ t: q.tier, g: Math.hypot(Math.max(Math.abs(T.x - q.x) - q.w / 2, 0), Math.max(Math.abs(T.z - q.z) - q.d / 2, 0)) / T.radius })).filter((o) => o.g < 1.6).map((o) => `t${o.t}:${o.g.toFixed(2)}R`).join(' ')} flat ${RANKS[T.rank].canFlatten}`);
  }
  return { hit, wu, d0 };
}
if (process.env.DBG) { const [t, sd, ph, dH, ang, pol] = process.env.DBG.split(','); console.log(trial(t, Number(sd), Number(ph) as 2 | 3, Number(dH), Number(ang), pol as Pol)); process.exit(0); }
const tally: Record<Pol, [number, number]> = { IGNORE: [0, 0], RADIAL: [0, 0], KEYS8: [0, 0] };
const hits: string[] = [];
for (const titan of TITAN_IDS) for (const seed of [1337, 7]) for (const phase of [2, 3] as const) for (const dH of [1.69, 1.9, 2.1, 2.3]) for (const ang of [0.5, 2.6]) {
  const cells: string[] = [];
  for (const pol of ['IGNORE', 'RADIAL', 'KEYS8'] as Pol[]) {
    const o = trial(titan, seed, phase, dH, ang, pol);
    if (!o) { cells.push(`${pol}:-`); continue; }
    tally[pol][0]++; if (o.hit) tally[pol][1]++;
    if (o.hit && pol !== 'IGNORE') hits.push(`${titan}/${seed} P${phase} d ${o.d0.toFixed(2)} H wu ${o.wu.toFixed(2)} ${pol}`);
    cells.push(`${pol}:${o.hit ? 'HIT' : 'ok'} wu ${o.wu.toFixed(2)}`);
  }
  console.log(`${titan}/${seed} P${phase} d ${dH} ang ${ang}  ${cells.join('  ')}`);
}
for (const p of ['IGNORE', 'RADIAL', 'KEYS8'] as Pol[]) console.log(`== ${p}: HIT ${tally[p][1]} / ${tally[p][0]}`);
for (const h of hits) console.log('  hit: ' + h);
