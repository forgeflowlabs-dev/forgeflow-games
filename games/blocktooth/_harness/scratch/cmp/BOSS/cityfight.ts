// SCRATCH (cmp/BOSS): one GATE 2 run (probe_sim loop), knobs from env; prints the state at the city spawn and the fight.
//   node cityfight.ts <titan> <biome> <seed> <fresh|full>
const KN = (await import('./knobs.ts')).KNOBS;
import type { BiomeId, RunMeta, TitanId, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META } from '../../../../src/core/types.ts';
import { SIM_HZ } from '../../../../src/core/config.ts';
const wm = await import('../../../../src/core/world.ts');
const dm = await import('../../../../src/upgrades/draft.ts');
const bm = await import('../../../bot.ts');
const um = await import('../../../../src/data/upgrades.ts');
const [titan, biome, seedS, metaS] = process.argv.slice(2);
const locked = um.UPGRADES.filter((u) => u.locked).map((u) => u.id).sort();
const META: RunMeta = metaS === 'full' ? { unlocked: locked.slice(), perk: null, palette: 0, reviveUsed: false } : { ...EMPTY_RUN_META, unlocked: [] };
const w: World = wm.createWorld({ titan: titan as TitanId, biome: biome as BiomeId, seed: Number(seedS) >>> 0, meta: META });
let spawned = false, last = 0, staggers = 0; const hitBy: Record<string, number> = {};
for (let i = 0; i < 13 * 60 * SIM_HZ && !w.run.result; i++) {
  let g = 0;
  while (dm.hasPendingDraft(w) && g++ < 200) {
    const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : dm.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!offer || !offer.length) break;
    dm.pickUpgrade(w, bm.botPickUpgrade(w, offer));
  }
  wm.stepWorld(w, bm.botInput(w));
  for (const e of w.events) {
    if (e.type === 'gateDefeated') console.log(`gate ${(e as any).slot} down @${w.t.toFixed(1)} LV ${w.titan.level} rank ${w.titan.rank}`);
    if (e.type === 'bossSpawn' && !spawned) { spawned = true; console.log(`CITY spawn @${w.t.toFixed(1)} LV ${w.titan.level} rank ${w.titan.rank} H ${w.titan.height.toFixed(1)} hp ${w.titan.maxHp} owned ${Object.entries(w.upgrades.owned).map(([k, v]) => k + ':' + v).join(',')}`); }
    if (spawned && e.type === 'bossHit') hitBy[e.part] = (hitBy[e.part] ?? 0) + e.dmg;
    if (spawned && e.type === 'bossStagger') staggers++;
  }
  const b = w.boss;
  if (spawned && b && b.role === 'main' && w.t - last >= 5) { last = w.t; console.log(`  t ${w.t.toFixed(0)} P${b.phase} boss ${(100 * b.hp / b.maxHp).toFixed(0)}% (max ${b.maxHp.toFixed(0)}) titan LV ${w.titan.level} hp ${(w.titan.hp / w.titan.maxHp).toFixed(2)}`); }
}
console.log(`END ${w.run.result} endT ${w.run.endT?.toFixed(1)} staggers ${staggers} hits by part ${Object.entries(hitBy).map(([k, v]) => k + ' ' + v.toFixed(0)).join(' ')} | ${KN}`);
