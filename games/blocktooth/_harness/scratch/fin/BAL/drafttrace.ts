export {};
// BAL scratch: draft trace for one run (gate bot). node drafttrace.ts molo whitestacks 99 [fresh|full]
import { EMPTY_RUN_META } from '../../../../src/core/types.ts';
const wm = await import('../../../../src/core/world.ts');
const dm = await import('../../../../src/upgrades/draft.ts');
const bm = await import('../../../bot.ts');
const um = await import('../../../../src/data/upgrades.ts');
const [titan, biome, seedS, meta = 'fresh', quiet] = process.argv.slice(2);
const locked = um.UPGRADES.filter((u) => u.locked).map((u) => u.id).sort();
const w = wm.createWorld({ titan: titan as any, biome: biome as any, seed: Number(seedS), meta: { ...EMPTY_RUN_META, unlocked: meta === 'full' ? locked.slice() : [] } });
let n = 0; let lv35 = NaN;
for (let i = 0; i < 740 * 30 && !w.run.result; i++) {
  let g = 0;
  while (dm.hasPendingDraft(w) && g++ < 200) {
    const chest = w.upgrades.chestDrafts > 0;
    const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : dm.rollOffer(w, chest);
    const desc = offer.map((id) => `${id}[${dm.cardSlot(w, id)} ${bm.botScoreUpgrade(w, id).toFixed(1)}${(um.UPGRADE_BY_ID as any)[id] ? ' ' + (um.UPGRADE_BY_ID as any)[id].tags.join('/') : ''}]`).join(' | ');
    const pick = bm.botPickUpgrade(w, offer);
    if (quiet !== 'q') console.log(`${w.t.toFixed(0).padStart(4)}s LV${String(w.titan.level).padStart(2)} slots ${dm.slotsUsed(w)}/8 -> ${pick.padEnd(24)} :: ${desc}`);
    dm.pickUpgrade(w, pick); n++;
  }
  wm.stepWorld(w, bm.botInput(w));
  if (Number.isNaN(lv35) && w.titan.level >= 35) lv35 = w.t;
}
const owned = Object.entries(w.upgrades.owned).filter(([, v]) => (v ?? 0) > 0).map(([k, v]) => `${k}x${v}`).join(' ');
console.log(`END ${w.run.result} @${w.t.toFixed(0)} LV ${w.titan.level} drafts ${n} LV35 @${lv35.toFixed(0)} capped ${JSON.stringify((w.gates as any).capped ?? null)}\nowned ${owned}`);
