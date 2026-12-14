// fx2/D scratch: 'evolution offered by LV 35' with the GATE 2 draft bot (probe_sim runOne draft path), 4 titans x 3 seeds.
// node _harness/scratch/fx2/D/lv35.ts [fresh|full] [seeds=1337,1338,1339]
import type { World } from '../../../../src/core/types.ts';
const { BIOME_IDS, EMPTY_RUN_META, TITAN_IDS } = await import('../../../../src/core/types.ts');
const { SIM_HZ } = await import('../../../../src/core/config.ts');
const { createWorld, stepWorld } = await import('../../../../src/core/world.ts');
const DR = await import('../../../../src/upgrades/draft.ts');
const { botInput, botPickUpgrade } = await import('../../../bot.ts');
const { UPGRADES, UPGRADE_BY_ID } = await import('../../../../src/data/upgrades.ts');
const { EVO_ROWS_OF_PART } = await import('../../../../src/data/evolutions.ts');
const meta = process.argv[2] === 'full' ? 'full' : 'fresh';
const seeds = (process.argv[3] ?? '1337,1338,1339').split(',').map(Number);
const PICKER = process.env.PICKER ?? 'bot';
/** kcrit.py handle_draft: EVO > (hint on the table → first owned card) > first owned card > slot 0 */
function naivePick(w: World, offer: readonly string[]): string {
  const evo = offer.find((id) => !!UPGRADE_BY_ID[id].evo); if (evo) return evo;
  const owned = offer.find((id) => (w.upgrades.owned[id] ?? 0) > 0);
  return owned ?? offer[0];
}
const locked = UPGRADES.filter((u) => u.locked).map((u) => u.id).sort();
let hit = 0, n = 0;
const per: Record<string, number> = {};
const ONLY = process.env.ONLY; for (const titan of TITAN_IDS.filter((t) => !ONLY || t === ONLY)) for (let si = 0; si < seeds.length; si++) {
  const seed = seeds[si], biome = BIOME_IDS[si % BIOME_IDS.length];
  const w: World = createWorld({ titan, biome, seed, meta: { ...EMPTY_RUN_META, unlocked: meta === 'full' ? locked.slice() : [] } });
  const maxTicks = 13 * 60 * SIM_HZ;
  let firstLv = -1, drafts = 0, at27 = '';
  const t0 = Date.now();
  for (let i = 0; i < maxTicks && !w.run.result && w.titan.level <= 35; i++) {
    let guard = 0;
    while (DR.hasPendingDraft(w)) {
      if (++guard > 200) break;
      const chest = w.upgrades.chestDrafts > 0;
      const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : DR.rollOffer(w, chest);
      if (!offer || offer.length === 0) break;
      if (w.titan.level <= 35) drafts++;
      if (!at27 && w.titan.level >= 27) at27 = DR.evolutionProgress(w).map((p) => `${p.evo.replace('evo_', '')}[${p.baseHave}/${p.baseNeed}${p.withHave ? '+W' : ''}]`).join(' ') || (Object.keys(w.upgrades.owned).some((id) => !!UPGRADE_BY_ID[id].evo) ? 'EVOLVED' : 'NONE-STARTED');
      if (firstLv < 0 && w.titan.level <= 35 && offer.some((id) => !!UPGRADE_BY_ID[id].evo)) firstLv = w.titan.level;
      const pick = PICKER === 'naive' ? naivePick(w, offer) : botPickUpgrade(w, offer);
      if (process.env.TRACE) console.log(`   LV${w.titan.level}${chest ? 'C' : ' '} [${offer.join(', ')}] -> ${pick}`);
      DR.pickUpgrade(w, pick);
    }
    stepWorld(w, botInput(w));
  }
  const owned = Object.entries(w.upgrades.owned).filter(([id]) => EVO_ROWS_OF_PART[id]).map(([id, k]) => `${id}x${k}`).join(' ');
  n++; if (firstLv > 0) { hit++; per[titan] = (per[titan] ?? 0) + 1; } else per[titan] = per[titan] ?? 0;
  console.log(`${titan.padEnd(10)} ${biome.padEnd(11)} seed ${seed} · stop LV${w.titan.level} ${w.run.result ?? ''} t=${w.t.toFixed(0)}s · drafts≤35 ${drafts} · first evo offered ${firstLv > 0 ? 'LV' + firstLv : '-'} · @LV27 ${at27} · recipe parts owned: ${owned} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
console.log(`\n--meta ${meta}: evolution offered by LV 35 in ${hit}/${n} · per titan ${JSON.stringify(per)}`);
