export {};
// BAL scratch: the cards + key stats a titan holds when probe_gatekeepers' atGate(…, 3) fixture reaches SWITCHBOARD-5.
import { EMPTY_RUN_META } from '../../../../src/core/types.ts';
import { RANK_LEVELS } from '../../../../src/core/config.ts';
const wm = await import('../../../../src/core/world.ts');
const dm = await import('../../../../src/upgrades/draft.ts');
const bm = await import('../../../bot.ts');
const ts = await import('../../../../src/titans/titansim.ts');
const NO = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
for (const [titan, biome] of [['voltkite', 'lockwater'], ['briarwick', 'lockwater'], ['voltkite', 'grideast']]) {
  const w = wm.createWorld({ titan: titan as any, biome: biome as any, seed: 1337, meta: { ...EMPTY_RUN_META, unlocked: [] } });
  w.cheats.god = true; w.cheats.noSpawns = true; w.gates.unlocked = 2 as any;
  const drafts = () => { let g = 0; while (dm.hasPendingDraft(w) && g++ < 200) { const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : dm.rollOffer(w, w.upgrades.chestDrafts > 0); if (!o || !o.length) break; dm.pickUpgrade(w, bm.botPickUpgrade(w, o)); } };
  for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[3] - 1; g++) { ts.gainGrowth(w, 1); drafts(); }
  for (let i = 0; i < 150; i++) { drafts(); wm.stepWorld(w, NO as any); }
  const S = w.titan.stats as any;
  console.log(`${titan}/${biome} LV ${w.titan.level} moveSpeed ${S.moveSpeed?.toFixed(3)} dashCharges ${S.dashCharges} dashCooldown ${S.dashCooldown?.toFixed(2)} dashDistance ${S.dashDistance?.toFixed(2)}`);
  console.log('  ' + Object.entries(w.upgrades.owned).filter(([, v]) => (v ?? 0) > 0).map(([k, v]) => `${k}x${v}`).join(' '));
}
