export {};
// BAL scratch: gate-bot matrix summary (LV 35 time, slot-4 lock/capped, result, slots-full level, min HP in the city fight).
// node matrix.ts [--meta fresh|full] [--seeds 1337,7,99] [--titans ..] [--biomes ..]
import type { TitanId, BiomeId } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, TITAN_IDS, BIOME_IDS } from '../../../../src/core/types.ts';
const wm = await import('../../../../src/core/world.ts');
const dm = await import('../../../../src/upgrades/draft.ts');
const bm = await import('../../../bot.ts');
const um = await import('../../../../src/data/upgrades.ts');
const argv = process.argv.slice(2);
const arg = (n: string, d: string | null = null) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const meta = arg('meta', 'fresh');
const locked = um.UPGRADES.filter((u) => u.locked).map((u) => u.id).sort();
const seeds = (arg('seeds', '1337,7,99') as string).split(/[,_]/).map(Number);
const titans = (arg('titans') ?? TITAN_IDS.join(',')).split(',') as TitanId[];
const biomes = (arg('biomes') ?? BIOME_IDS.join(',')).split(',') as BiomeId[];
let caps = 0, deaths = 0, n = 0; const lv35: number[] = [];
for (const biome of biomes) for (const titan of titans) for (const seed of seeds) {
  const w = wm.createWorld({ titan, biome, seed, meta: { ...EMPTY_RUN_META, unlocked: meta === 'full' ? locked.slice() : [] } });
  let t35 = NaN, fullLv = NaN, lock4 = NaN, cap4 = false, minMain = 1, ovf = 0;
  for (let i = 0; i < 740 * 30 && !w.run.result; i++) {
    let g = 0;
    while (dm.hasPendingDraft(w) && g++ < 200) {
      const chest = w.upgrades.chestDrafts > 0;
      const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : dm.rollOffer(w, chest);
      const p = bm.botPickUpgrade(w, offer); if (p.startsWith('ovf_')) ovf++;
      dm.pickUpgrade(w, p);
    }
    if (Number.isNaN(fullLv) && dm.slotsFull(w)) fullLv = w.titan.level;
    wm.stepWorld(w, bm.botInput(w));
    for (const ev of w.events) if (ev.type === 'gateLocked' && ev.slot === 4 && Number.isNaN(lock4)) { lock4 = w.t; cap4 = ev.capped; }
    if (Number.isNaN(t35) && w.titan.level >= 35) t35 = w.t;
    if (w.boss && w.boss.alive && w.boss.role === 'main') minMain = Math.min(minMain, w.titan.hp / w.titan.maxHp);
  }
  n++; if (cap4) caps++; if (w.run.result === 'dead') deaths++; lv35.push(t35);
  console.log(`${biome.padEnd(11)} ${titan.padEnd(10)} ${String(seed).padEnd(5)} ${String(w.run.result).padEnd(5)} @${w.t.toFixed(0).padStart(3)} LV35 @${t35.toFixed(0)} lock4 @${lock4.toFixed(0)}${cap4 ? ' CAP' : ''} slotsFull LV${fullLv} ovf ${ovf} minHpMain ${(minMain * 100).toFixed(0)}%`);
}
lv35.sort((a, b) => a - b);
console.log(`SUMMARY meta ${meta} runs ${n} caps ${caps} deaths ${deaths} LV35 median ${lv35[Math.floor(n / 2)].toFixed(0)} max ${lv35[n - 1].toFixed(0)}`);
