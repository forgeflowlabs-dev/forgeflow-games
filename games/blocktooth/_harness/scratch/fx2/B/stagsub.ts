// Lane B scratch (fx2 item 3): the nameplate subtitle through each gatekeeper's stagger. Fills the meter with the
// real addMeter (full → stagger), steps the real sim and prints b.subtitle (what bossbar.ts shows) before, during
// and after the stagger.  node _harness/scratch/fx2/B/stagsub.ts
import type { GateId, TitanInput, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, GATE_IDS } from '../../../../src/core/types.ts';
import { RANK_LEVELS, SIM_HZ } from '../../../../src/core/config.ts';
import * as world from '../../../../src/core/world.ts';
import * as draft from '../../../../src/upgrades/draft.ts';
import * as bot from '../../../bot.ts';
import * as titansim from '../../../../src/titans/titansim.ts';
import * as bosses from '../../../../src/ai/bosses/index.ts';
const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
function drafts(w: World): void {
  let g = 0;
  while (draft.hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    draft.pickUpgrade(w, bot.botPickUpgrade(w, o));
  }
}
let bad = 0;
for (const gate of GATE_IDS as readonly GateId[]) {
  const s = GATE_IDS.indexOf(gate) + 1;
  const w = world.createWorld({ titan: 'molo', biome: 'grideast', seed: 1337, meta: { ...EMPTY_RUN_META, unlocked: [] } });
  w.cheats.god = true; w.cheats.noSpawns = true; w.gates.unlocked = (s - 1) as 0 | 1 | 2;
  for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[s] - 1; g++) { titansim.gainGrowth(w, 1); drafts(w); }
  for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
  titansim.gainGrowth(w, 1); drafts(w);
  w.cheats.noSpawns = false;
  for (let i = 0; i < 10 * SIM_HZ && !(w.boss && w.boss.alive); i++) world.stepWorld(w, NO);
  const b = w.boss!;
  while (b.introT > 0) world.stepWorld(w, NO);
  for (let i = 0; i < 2 * SIM_HZ; i++) world.stepWorld(w, NO);
  const before = b.subtitle;
  bosses.addMeter(w, b, 2);                      // full meter → the stagger
  const seen = new Set<string>();
  let during = '', ticks = 0;
  while (b.staggerT > 0 && ticks++ < 10 * SIM_HZ) { world.stepWorld(w, NO); if (b.staggerT > 0) { seen.add(b.subtitle); during = b.subtitle; } }
  world.stepWorld(w, NO);
  const after = b.subtitle, attackAfter = b.attack;
  console.log(`${gate}: before "${before}" | during ${[...seen].map((x) => `"${x}"`).join(', ')} (${(ticks / SIM_HZ).toFixed(1)} s) | first tick after "${after}" (attack ${attackAfter})`);
  if (seen.size !== 1 || !/NOW$/.test(during) || /NOW$/.test(after)) bad++;
}
console.log(bad ? `STAGGER SUBTITLES: ${bad} gatekeeper(s) wrong` : 'STAGGER SUBTITLES OK: one "… NOW" beat for the whole stagger, gone on the first tick after');
