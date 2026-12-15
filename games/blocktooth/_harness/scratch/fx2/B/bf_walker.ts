// Lane B scratch (fx2 item 1): is standing behind CORDON-2 and hitting the pack a READ-AND-REACT spot, not a trap?
//   node _harness/scratch/fx2/B/bf_walker.ts [--seeds 3] [--free]
// The real sim (home Size II, LV 16, the real CORDON-2 module, god so a hit is read from the telegraph's own
// `telegraphFire.hit`, spawns off). For each titan × phase (P2, P3) × stand spot behind the rig (angle off straight
// behind 0 / 10 / 20 / 30 / 45 / 60°, distance keep-out + 0.02 H and + 0.35 H), the rig is turned away from the titan,
// its decision clock is parked (b.cd = 99, no other attack), and the rear-arc clock is left to run: BACKFIRE fires on
// its own dwell rule. Then one of four players:
//   IGNORE      stands on its spot (auto-attacking the pack, no input)            → must be HIT (the punish is real)
//   SIDESTEP    0.35 s after the tell appears, walks perpendicular to the cone's axis, toward its own side (the natural
//               "step off the exhaust"; the rig's keep-out slides it round the back; the other side when a building it
//               cannot flatten walls its own side off before the cone's edge; straight back out when both sides are
//               walled — a player sees the walls; a player already clear of the cone stays put), no dash  → must ESCAPE
//   BACKOUT     0.35 s, then walks straight away from the pack (out past the reach), no dash      → reported
//   BEST        0.35 s, then the best of 16 straight headings (reported: is ANY walk-out possible?)
// Also prints the dwell (s in the rear arc before the tell), the windup, and the fire position.
import type { BossState, TitanId, TitanInput, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, TITAN_IDS } from '../../../../src/core/types.ts';
import { RANKS, RANK_LEVELS, SIM_HZ } from '../../../../src/core/config.ts';
import * as citysim from '../../../../src/city/citysim.ts';
import { circleInShape } from '../../../../src/core/math.ts';
import * as world from '../../../../src/core/world.ts';
import * as draft from '../../../../src/upgrades/draft.ts';
import * as bot from '../../../bot.ts';
import * as titansim from '../../../../src/titans/titansim.ts';
import * as bosses from '../../../../src/ai/bosses/index.ts';

const argv = process.argv.slice(2);
const nSeeds = Number(argv[argv.indexOf('--seeds') + 1] ?? 1) || 1;
const SEEDS = [1337, 7, 99].slice(0, argv.includes('--seeds') ? nSeeds : 1);
const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
const REACT = 0.35;
const HOLD = !argv.includes('--free');

function drafts(w: World): void {
  let g = 0;
  while (draft.hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    draft.pickUpgrade(w, bot.botPickUpgrade(w, o));
  }
}
function fielded(titan: TitanId, seed: number): World {
  const w = world.createWorld({ titan, biome: 'grideast', seed, meta: { ...EMPTY_RUN_META, unlocked: [] } });
  w.cheats.god = true; w.cheats.noSpawns = true;
  w.gates.unlocked = 1;
  for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[2] - 1; g++) { titansim.gainGrowth(w, 1); drafts(w); }
  for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
  titansim.gainGrowth(w, 1); drafts(w);
  w.cheats.noSpawns = false;
  for (let i = 0; i < 10 * SIM_HZ && !(w.boss && w.boss.alive); i++) world.stepWorld(w, NO);
  w.cheats.noSpawns = true;
  const b = w.boss!;
  while (b.introT > 0) world.stepWorld(w, NO);
  for (const e of w.enemies) e.alive = false;
  w.enemies.length = 0;
  return w;
}

/** does a straight walk along (ux, uz) (sliding on CORDON-2's keep-out) meet a building the titan cannot flatten
 *  before its body leaves the cone? (0.85 R body, 0.05 H steps) */
function walled(w: World, b: BossState, cone: { k: 'cone'; x: number; z: number; dir: number; half: number; r: number }, ux: number, uz: number): boolean {
  const T = w.titan, c = w.city, H = bosses.bossH(w, b), rc = T.radius, flat = RANKS[T.rank].canFlatten, buf: number[] = [];
  const keep = 1.2 * H + T.radius;
  let x = T.x, z = T.z;
  for (let s = 0; s < 6 * H && circleInShape(cone, x, z, T.radius); s += 0.05 * H) {
    x += ux * 0.05 * H; z += uz * 0.05 * H;
    const dx = x - b.x, dz = z - b.z, dd = Math.hypot(dx, dz);
    if (dd < keep) { x = b.x + (dx / dd) * keep; z = b.z + (dz / dd) * keep; }
    buf.length = 0;
    citysim.buildingsInRect(c, x - rc, z - rc, x + rc, z + rc, buf);
    for (const id of buf) {
      const bd = c.buildings[id];
      if (!bd || bd.collapsed || !(bd.alive > 0) || bd.tier <= flat) continue;
      const qx = Math.max(bd.x - bd.w / 2, Math.min(x, bd.x + bd.w / 2)), qz = Math.max(bd.z - bd.d / 2, Math.min(z, bd.z + bd.d / 2));
      if (Math.hypot(x - qx, z - qz) < rc) return true;
    }
  }
  return false;
}
type BfShape = { x: number; z: number; dir: number };
type Policy = 'IGNORE' | 'SIDESTEP' | 'BACKOUT' | 'BEST';
interface Out { hit: boolean; dwell: number; windup: number; fired: boolean; fireD: number; fireA: number; pocket: boolean }

/** place the rig on an open spot facing +x·sin/…; the titan behind it at (angle off straight behind, distance) */
function place(w: World, b: BossState, offDeg: number, extraH: number): void {
  const T = w.titan, H = bosses.bossH(w, b);
  const keep = 1.2 * H + T.radius;
  const back = b.heading + Math.PI + (offDeg * Math.PI) / 180;
  const r = keep + extraH * H;
  T.x = b.x + Math.sin(back) * r; T.z = b.z + Math.cos(back) * r;
  T.vx = 0; T.vz = 0;
  T.heading = Math.atan2(b.x - T.x, b.z - T.z);
}

function trial(titan: TitanId, seed: number, phase: 2 | 3, offDeg: number, extraH: number, pol: Policy): Out {
  const w = fielded(titan, seed);
  const b = w.boss!, T = w.titan;
  b.hp = b.maxHp * (phase === 2 ? 0.5 : 0.2);
  for (let i = 0; i < 3; i++) world.stepWorld(w, NO);     // checkPhase → phase (a reconfiguring beat may start)
  // let the reconfiguring beat run out with the titan far in front, then park the decision clock
  for (let i = 0; i < 3 * SIM_HZ && b.attack; i++) world.stepWorld(w, NO);
  b.cd = 99; b.data.backfireCd = 0; b.data.rearT = 0;
  place(w, b, offDeg, extraH);
  const h0 = b.heading;
  const H = bosses.bossH(w, b);
  let t = 0, tg0 = -1, tgT = 0, dwell = NaN, windup = NaN, fired = false, hit = false, fireD = NaN, fireA = NaN;
  let hx = 0, hz = 0;
  let shape0: BfShape | null = null;
  const sx = T.x, sz = T.z;
  let pocket = false, stay = false;
  for (let i = 0; i < 8 * SIM_HZ; i++) {
    let inp = NO;
    if (tg0 >= 0 && t - tgT >= REACT && pol !== 'IGNORE') {
      if (hx === 0 && hz === 0) {
        const tg = w.telegraphs.find((q) => q.id === tg0)!;
        const s = tg.shape as unknown as { k: 'cone'; x: number; z: number; dir: number; half: number; r: number };
        const ax = Math.sin(s.dir), az = Math.cos(s.dir);
        if (pol === 'SIDESTEP') {
          const px = az, pz = -ax;                          // perpendicular to the axis
          let side = (T.x - s.x) * px + (T.z - s.z) * pz >= 0 ? 1 : -1;
          // a player already clear of the cone stays put; one whose own side is walled off before the cone's edge
          // (a building it cannot flatten) sees the wall and steps the other way
          if (!circleInShape(s, T.x, T.z, T.radius)) { stay = true; hx = 1; }
          else {
            if (walled(w, b, s, px * side, pz * side)) side = -side;
            hx = px * side; hz = pz * side;
            // both sides walled (a street corridor along the cone's axis): back straight out along it instead
            if (walled(w, b, s, hx, hz)) { const dx = T.x - s.x, dz = T.z - s.z, m = Math.hypot(dx, dz) || 1; hx = dx / m; hz = dz / m; }
          }
        } else if (pol === 'BACKOUT') {
          const dx = T.x - s.x, dz = T.z - s.z, m = Math.hypot(dx, dz) || 1;
          hx = dx / m; hz = dz / m;
        } else {
          // BEST: the heading whose straight walk (at walk speed, over the time left) ends farthest outside the cone
          let best = -Infinity;
          const left = Math.max(0, tg.windup - tg.t) * bosses.titanWalk(w) * 0.85;
          for (let k = 0; k < 16; k++) {
            const a = (k / 16) * Math.PI * 2, ux = Math.sin(a), uz = Math.cos(a);
            let x = T.x + ux * left, z = T.z + uz * left;
            const dx = x - b.x, dz = z - b.z, dd = Math.hypot(dx, dz), keep = 1.2 * H + T.radius;
            if (dd < keep) { x = b.x + (dx / dd) * keep; z = b.z + (dz / dd) * keep; }
            const sc = circleInShape(s, x, z, T.radius) ? -Math.hypot(x - s.x, z - s.z) : 100 - left;
            if (sc > best) { best = sc; hx = ux; hz = uz; }
          }
        }
      }
      inp = stay ? NO : { mx: hx, mz: hz, ability: false, abilityHeld: false, dash: false };
    }
    // before the tell (and IGNORE throughout): stand on the spot, auto-attacking the pack. (Pressing the stick INTO
    // the rig is not "standing": CORDON-2's yieldWall backs the rig off by the overlap, so a titan walking into it
    // shoves it along — the telegraph stays put and that titan walks out through the cone's apex.)
    world.stepWorld(w, inp);
    // the stand spot overlapped a building: the city pushed the titan off it on the first tick (a wall pocket)
    if (i === 0 && Math.hypot(T.x - sx, T.z - sz) > 0.05 * H) pocket = true;
    t += 1 / SIM_HZ;
    b.cd = Math.max(b.cd, 50);
    // HOLD: the rig keeps facing away until the tell (as it does through an OVERHEATED window / a toss, turn × 0.15 /
    // × 0.3) — the worst case for the titan behind it; FREE lets keepRange turn it (1.05 / 1.2 rad/s)
    if (HOLD && tg0 < 0) { b.heading = h0; bosses.refreshParts(b); }
    if (tg0 < 0) {
      const tg = w.telegraphs.find((q) => q.owner === 'boss' && q.tag === 'backfire' && q.alive && !q.fired);
      if (tg) { tg0 = tg.id; tgT = t; dwell = t; windup = tg.windup; shape0 = tg.shape as unknown as BfShape; if (process.env.DBG) console.log('SPAWN', JSON.stringify(tg.shape), 'rig', b.x.toFixed(1), b.z.toFixed(1), 'hd', b.heading.toFixed(3), 'titan', T.x.toFixed(1), T.z.toFixed(1)); }
    }
    for (const e of w.events) {
      if (e.type === 'telegraphFire' && e.id === tg0) {
        fired = true; hit = e.hit;
        const s = shape0;
        if (s) { fireD = Math.hypot(T.x - s.x, T.z - s.z) / H; let a = Math.atan2(T.x - s.x, T.z - s.z) - s.dir; a = Math.atan2(Math.sin(a), Math.cos(a)); fireA = Math.abs(a) * 180 / Math.PI; }
      }
    }
    if (process.env.DBG && (i % 6 === 0 || fired)) {
      const pk = bosses.bossH(w, b);
      const ax = b.x - Math.sin(b.heading) * 0.95 * pk, az = b.z - Math.cos(b.heading) * 0.95 * pk;
      console.log(`  t ${t.toFixed(2)} titan-rig ${(Math.hypot(T.x - b.x, T.z - b.z) / H).toFixed(2)} H · titan-apex ${(Math.hypot(T.x - ax, T.z - az) / H).toFixed(2)} H · off-behind ${(Math.abs(Math.atan2(Math.sin(Math.atan2(T.x - b.x, T.z - b.z) - b.heading - Math.PI), Math.cos(Math.atan2(T.x - b.x, T.z - b.z) - b.heading - Math.PI))) * 180 / Math.PI).toFixed(0)}° · rearT ${(b.data.rearT ?? 0).toFixed(2)} atk ${b.attack} tg ${tg0} fired ${fired} hit ${hit} v ${(Math.hypot(T.vx, T.vz) / H).toFixed(2)} alive ${T.alive} hp ${T.hp.toFixed(0)}`);
    }
    if (fired) break;
  }
  return { hit, dwell, windup, fired, fireD, fireA, pocket };
}

if (process.env.DBG) { const [tt, pol, off] = process.env.DBG.split(','); console.log(trial(tt as TitanId, Number(process.env.SEED ?? 1337), Number(process.env.PH ?? 2) as 2 | 3, Number(off), Number(process.env.EX ?? 0.02), pol as Policy)); process.exit(0); }
const POLS: Policy[] = ['IGNORE', 'SIDESTEP', 'BACKOUT', 'BEST'];
const tally: Record<Policy, { n: number; hit: number; nofire: number }> = { IGNORE: { n: 0, hit: 0, nofire: 0 }, SIDESTEP: { n: 0, hit: 0, nofire: 0 }, BACKOUT: { n: 0, hit: 0, nofire: 0 }, BEST: { n: 0, hit: 0, nofire: 0 } };
const OFFS = [0, 10, 20, 30, 45, 60];
const pockets: Record<Policy, { n: number; hit: number }> = { IGNORE: { n: 0, hit: 0 }, SIDESTEP: { n: 0, hit: 0 }, BACKOUT: { n: 0, hit: 0 }, BEST: { n: 0, hit: 0 } };
const EXTRA = [0.02, 0.35];
const sideHits: string[] = [];
for (const titan of TITAN_IDS) for (const seed of SEEDS) for (const phase of [2, 3] as const) {
  const line: string[] = [];
  for (const off of OFFS) for (const ex of EXTRA) {
    const cells: string[] = [];
    for (const pol of POLS) {
      const o = trial(titan, seed, phase, off, ex, pol);
      if (o.pocket) { pockets[pol].n++; if (o.hit) pockets[pol].hit++; cells.push(`${pol[0]}:${o.hit ? 'hit' : 'ok '}(pocket)`); continue; }
      tally[pol].n++;
      if (!o.fired) { tally[pol].nofire++; cells.push(`${pol[0]}:-`); continue; }
      if (o.hit) tally[pol].hit++;
      if (o.hit && pol === 'SIDESTEP') sideHits.push(`${titan}/${seed} P${phase} off ${off}° +${ex} H: wu ${o.windup.toFixed(2)} s, at fire ${o.fireD.toFixed(2)} H / ${o.fireA.toFixed(0)}°`);
      cells.push(`${pol[0]}:${o.hit ? 'HIT' : 'ok '}${pol === 'IGNORE' ? ` dwell ${o.dwell.toFixed(2)} wu ${o.windup.toFixed(2)}` : ''}`);
    }
    line.push(`  off ${String(off).padStart(2)}° +${ex.toFixed(2)} H  ${cells.join('  ')}`);
  }
  console.log(`${titan} seed ${seed} P${phase}`);
  for (const l of line) console.log(l);
}
console.log('\n== totals (a trial whose BACKFIRE never fired is "-": the titan was not in the rear arc long enough / outside the band)');
for (const p of POLS) console.log(`  ${p.padEnd(9)} trials ${tally[p].n}  fired ${tally[p].n - tally[p].nofire}  HIT ${tally[p].hit}  escaped ${tally[p].n - tally[p].nofire - tally[p].hit}`);
console.log('== wall pockets (the stand spot overlapped a building; the city pushed the titan off it — reported apart):');
for (const p of POLS) console.log(`  ${p.padEnd(9)} trials ${pockets[p].n}  HIT ${pockets[p].hit}`);
// IGNORE by angle: the cone must still punish the spot straight behind (0–20°) and leave the flank (45–60°)
if (sideHits.length) { console.log('SIDESTEP hits:'); for (const s of sideHits) console.log('  ' + s); }
