// RING lane scratch check (TITAN PASS 4.1 item 3): IRON GULLY's cone breath takes at most HIT_CAP (0.55) x max HP
// IN TOTAL per breath, for every titan, at Size IV (the city fight) and at Size V (KEEP GOING), phases 1-3.
//   node _harness/scratch/tp/RING/breath_cap.ts
// Reads the LIVE telegraph the module spawns (dmg per second x the tick-rounded active time = the breath's total)
// and the uncapped bossHostile(w, 50) at the same moment. Also replays irongully's breathDps and bossTelegraph's
// generic DoT cap on the same numbers, with and without the breathDps line, to show the final dmg is bit-identical.
import type { TitanId, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, TITAN_IDS } from '../../../../src/core/types.ts';
import { createWorld, stepWorld } from '../../../../src/core/world.ts';
import { BOSS_HIT_CAP } from '../../../../src/core/config.ts';
import { gainGrowth } from '../../../../src/titans/titansim.ts';
import { bossHostile, spawnBoss } from '../../../../src/ai/bosses/index.ts';
import { hasPendingDraft, pickUpgrade, rollOffer } from '../../../../src/upgrades/draft.ts';
import { botPickUpgrade } from '../../../bot.ts';

const NO = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
const HIT_CAP = 0.55, ACTIVE = 1.2, DPS = 50;
const dmgS = Math.ceil(ACTIVE / 0.2 - 1e-6) * 0.2;
function drafts(w: World): void {
  let g = 0;
  while (hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer?.length ? w.upgrades.offer : rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    pickUpgrade(w, botPickUpgrade(w, o));
  }
}
let bad = 0, n = 0, identical = 0;
for (const titan of TITAN_IDS as readonly TitanId[]) {
  for (const lv of [34, 40]) {
    const w = createWorld({ titan, biome: 'whitestacks', seed: 1, meta: { ...EMPTY_RUN_META, unlocked: [] } });
    w.cheats.god = true; w.cheats.noSpawns = true;
    w.gates.unlocked = 4;
    for (let g = 0; g < 300 && w.titan.level < lv; g++) { gainGrowth(w, 1); drafts(w); }
    for (let i = 0; i < 60; i++) { drafts(w); stepWorld(w, NO); }
    for (const e of w.enemies) e.alive = false;
    if (w.boss && w.boss.alive) w.boss.alive = false;
    spawnBoss(w, 'irongully');
    const b = w.boss!;
    for (const ph of [1, 2, 3] as const) {
      b.phase = ph;
      let got = false;
      for (let k = 0; k < 30 * 90 && !got; k++) {
        const seen = new Set(w.telegraphs.filter((t) => t.alive).map((t) => t.id));
        const raw = bossHostile(w, DPS);
        drafts(w); stepWorld(w, NO);
        b.phase = ph; if (b.hp < 0.5 * b.maxHp) b.hp = b.maxHp;
        for (const t of w.telegraphs) {
          if (!t.alive || seen.has(t.id) || t.tag !== 'coneBreath') continue;
          got = true; n++;
          const cap = BOSS_HIT_CAP * Math.max(1, w.titan.maxHp);
          const total = t.dmg * dmgS;
          // replay: with the breathDps line (min(raw, HIT_CAP maxHp / active)) and without it (raw), then the DoT cap
          const fx2 = (d: number) => (d * dmgS > cap ? cap / dmgS : d);
          const withLine = fx2(Math.min(raw, HIT_CAP * Math.max(1, w.titan.maxHp) / ACTIVE)), without = fx2(raw);
          if (withLine === without && withLine === t.dmg) identical++;
          const ok = total <= cap * (1 + 1e-12);
          if (!ok) bad++;
          console.log(`${ok ? 'ok ' : 'BAD'} ${titan.padEnd(10)} LV ${w.titan.level} Size ${w.titan.rank + 1} P${ph}: uncapped breath ${Math.round(raw * dmgS)} `
            + `(${(100 * raw * dmgS / w.titan.maxHp).toFixed(0)} % of ${w.titan.maxHp}) -> tell total ${total.toFixed(1)} = ${(100 * total / w.titan.maxHp).toFixed(1)} % max HP `
            + `(cap ${(100 * HIT_CAP).toFixed(0)} %) · dmg bit-identical with/without breathDps: ${withLine === without && withLine === t.dmg}`);
        }
      }
      if (!got) { console.log(`MISS ${titan} LV ${lv} P${ph}: no coneBreath in 90 s`); bad++; }
    }
  }
}
console.log(`breath_cap: ${n} breaths · ${bad} bad · ${identical}/${n} bit-identical`);
process.exit(bad ? 1 : 0);
