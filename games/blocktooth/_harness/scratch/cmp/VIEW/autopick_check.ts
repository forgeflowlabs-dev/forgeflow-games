// VIEW lane scratch: overflowAutoPick cases on a real slot-full world (same setup as probe_evolutions §12), + the full
// auto-file path the UI takes (rollOffer -> overflowAutoPick -> pickUpgrade) consumes the draft and applies the perk.
import * as WM from '../../../../src/core/world.ts';
import * as DR from '../../../../src/upgrades/draft.ts';
import { UPGRADES } from '../../../../src/data/upgrades.ts';
import { EVOLUTIONS } from '../../../../src/data/evolutions.ts';
import { ULT } from '../../../../src/core/config.ts';
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'ok    ' : 'FAIL  ') + m); if (!c) fails++; };
const mk = (seed: number) => {
  const w = WM.createWorld({ titan: 'briarwick', biome: 'grideast', seed });
  for (const r of EVOLUTIONS) w.upgrades.banished.push(r.id);
  for (const u of UPGRADES) if (DR.isEligible(w, u)) w.upgrades.owned[u.id] = u.maxStacks;
  return w;
};
const ALL = ['ovf_sick_day', 'ovf_hot_tip', 'ovf_hard_hat'];
{ const w = mk(1); w.titan.hp = w.titan.maxHp * 0.5; ok(DR.overflowAutoPick(w, ALL) === 'ovf_sick_day', 'hurt 50% -> SICK DAY'); }
{ const w = mk(2); w.titan.hp = w.titan.maxHp * 0.97; if (w.ult) { w.ult.ready = false; w.ult.charge = 0; }
  ok(DR.overflowAutoPick(w, ALL) === 'ovf_hot_tip', 'missing 3% (< OVF_AUTO_HURT), UPROAR not ready -> HOT TIP'); }
{ const w = mk(3); if (w.ult) { w.ult.ready = true; } w.upgrades.shield = 0; ok(DR.overflowAutoPick(w, ALL) === 'ovf_hard_hat', 'full HP, UPROAR ready, no shield -> HARD HAT'); }
{ const w = mk(4); if (w.ult) w.ult.ready = true; w.upgrades.shield = w.titan.maxHp; w.titan.hp = w.titan.maxHp * 0.99;
  ok(DR.overflowAutoPick(w, ALL) === 'ovf_sick_day', 'UPROAR ready, shield capped, a scratch -> SICK DAY'); }
{ const w = mk(5); ok(DR.overflowAutoPick(w, ['ovf_hot_tip', UPGRADES[0].id]) === null, 'an offer holding a card -> null (the screen opens)'); ok(DR.overflowAutoPick(w, []) === null, 'empty offer -> null'); }
{ const w = mk(6); w.titan.hp = w.titan.maxHp * 0.4; w.upgrades.pendingDrafts = 1;
  const o = DR.rollOffer(w); const id = DR.overflowAutoPick(w, o); const hp0 = w.titan.hp;
  ok(o.every((x) => DR.isOverflowReward(x)) && id === 'ovf_sick_day', `slot-full level-up offer ${o.join(',')} -> auto ${id}`);
  DR.pickUpgrade(w, id as string);
  ok(w.upgrades.pendingDrafts === 0 && w.upgrades.offer === null && w.titan.hp > hp0, `auto-file consumed the draft and healed (${hp0.toFixed(0)} -> ${w.titan.hp.toFixed(0)})`);
  ok(!DR.hasPendingDraft(w), 'nothing owed after the auto-file'); }
{ const w = mk(7); w.upgrades.pendingDrafts = 1; if (w.ult) { w.ult.ready = false; w.ult.charge = 0; }
  const o = DR.rollOffer(w); const id = DR.overflowAutoPick(w, o); DR.pickUpgrade(w, id as string);
  ok(id === 'ovf_hot_tip' && !!w.ult && w.ult.charge > 0, `full HP -> HOT TIP, UPROAR ${w.ult ? w.ult.charge.toFixed(1) : '-'} of ${ULT.max}`); }
console.log(fails ? `autopick_check: ${fails} FAILED` : 'autopick_check: PASS');
process.exit(fails ? 1 : 0);
