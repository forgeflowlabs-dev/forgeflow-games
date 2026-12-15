// K4 diagnostic (scratch, read-only on the sim): why probe_gatekeepers case 7's avoider stays engaged.
// Same fixture as the probe (atGate + lockAndSpawn + avoidInput), sampled once per second.
import type { BiomeId, BossState, TitanId, TitanInput, World } from '../../../src/core/types.ts';
import { EMPTY_RUN_META } from '../../../src/core/types.ts';
import { RANK_LEVELS, SIM_HZ } from '../../../src/core/config.ts';
const world = await import('../../../src/core/world.ts');
const draft = await import('../../../src/upgrades/draft.ts');
const bot = await import('../../bot.ts');
const titansim = await import('../../../src/titans/titansim.ts');
const bosses = await import('../../../src/ai/bosses/index.ts');
const gates = await import('../../../src/meta/gates.ts');
const citysim = await import('../../../src/city/citysim.ts');
const Q = { x: 0, z: 0, bumpTier: -1 };
const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
function drafts(w: World) { let g = 0; while (draft.hasPendingDraft(w) && g++ < 200) { const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0); if (!o || !o.length) break; draft.pickUpgrade(w, bot.botPickUpgrade(w, o)); } }
function atGate(titan: TitanId, biome: BiomeId, seed: number, s: number): World {
  const w = world.createWorld({ titan, biome, seed, meta: { ...EMPTY_RUN_META, unlocked: [] } });
  w.cheats.god = true; w.cheats.noSpawns = true; w.gates.unlocked = (s - 1) as 0 | 1 | 2;
  for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[s] - 1; g++) { titansim.gainGrowth(w, 1); drafts(w); }
  for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
  for (const e of w.enemies) e.alive = false; w.enemies.length = 0; return w;
}
function lockAndSpawn(w: World): BossState | null {
  titansim.gainGrowth(w, 1); drafts(w); w.cheats.noSpawns = false;
  for (let i = 0; i < 10 * SIM_HZ && !(w.boss && w.boss.alive); i++) { world.stepWorld(w, NO); for (const e of w.enemies) e.alive = false; }
  w.cheats.noSpawns = true; return w.boss && w.boss.alive ? w.boss : null;
}
function avoidInput(w: World, b: BossState): TitanInput {
  const T = w.titan, Bd = w.city.bounds; T.stats.damage = 0; T.stats.smashDamage = 0;
  let dx = T.x - b.x, dz = T.z - b.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  const edge = Math.max(3, 2 * T.radius);
  const atMinX = T.x < Bd.minX + edge, atMaxX = T.x > Bd.maxX - edge, atMinZ = T.z < Bd.minZ + edge, atMaxZ = T.z > Bd.maxZ - edge;
  if ((atMinX && dx < 0) || (atMaxX && dx > 0)) dx = 0; if ((atMinZ && dz < 0) || (atMaxZ && dz > 0)) dz = 0;
  if (Math.hypot(dx, dz) < 0.2) { const cx = (Bd.minX + Bd.maxX) / 2, cz = (Bd.minZ + Bd.maxZ) / 2; dx = Math.sign(cx - T.x) || 1; dz = Math.sign(cz - T.z) || 1; if (Math.abs(b.x - T.x) > Math.abs(b.z - T.z)) dx = 0; else dz = 0; }
  const m = Math.hypot(dx, dz) || 1; return { mx: dx / m, mz: dz / m, ability: false, abilityHeld: false, dash: false };
}
for (const [titan, biome, s] of [['molo', 'grideast', 3], ['voltkite', 'grideast', 2], ['voltkite', 'grideast', 1]] as [TitanId, BiomeId, number][]) {
  const w = atGate(titan, biome, 1337, s); w.cheats.noSpawns = false;
  const b = lockAndSpawn(w); if (!b) { console.log('not fielded'); continue; }
  const T = w.titan, Bd = w.city.bounds, H = bosses.bossH(w, b);
  const walk = bosses.titanWalk(w);
  console.log(`\n${b.id} × ${titan}/${biome}: H ${H.toFixed(1)} m · walk ${walk.toFixed(1)} m/s (${(walk / H).toFixed(2)} H/s) · bounds x ${Bd.minX.toFixed(0)}..${Bd.maxX.toFixed(0)} z ${Bd.minZ.toFixed(0)}..${Bd.maxZ.toFixed(0)} · ring ${bosses.gateRing(w).toFixed(0)} m`);
  let px = T.x, pz = T.z, pbx = b.x, pbz = b.z, eng0 = w.gates.engagedS;
  for (let sec = 1; sec <= 90 && b.alive; sec++) {
    for (let i = 0; i < SIM_HZ; i++) world.stepWorld(w, avoidInput(w, b));
    const tv = Math.hypot(T.x - px, T.z - pz), bv = Math.hypot(b.x - pbx, b.z - pbz);
    const inp = avoidInput(w, b); const probeHit = citysim.resolveCircleVsCity(w.city, T.x + inp.mx * 0.5 * T.radius, T.z + inp.mz * 0.5 * T.radius, T.radius, T.rank as 0 | 1 | 2 | 3 | 4, Q);
    const edgeD = Math.min(T.x - Bd.minX, Bd.maxX - T.x, T.z - Bd.minZ, Bd.maxZ - T.z);
    if (sec % 5 === 0 || sec <= 6) console.log(`  t${String(sec).padStart(3)} dist ${(Math.hypot(T.x - b.x, T.z - b.z) / H).toFixed(2)} H · titan ${(tv / walk).toFixed(2)}×walk · rig ${(bv / walk).toFixed(2)}×walk · titan→edge ${(edgeD / H).toFixed(1)} H · engaged +${(w.gates.engagedS - eng0).toFixed(1)} s · p ${w.gates.pressure} · mode ${b.data.mode ?? b.attack ?? ''} · building ahead ${probeHit ? 'tier ' + Q.bumpTier : 'none'}`);
    px = T.x; pz = T.z; pbx = b.x; pbz = b.z; eng0 = w.gates.engagedS;
  }
}
void gates;
