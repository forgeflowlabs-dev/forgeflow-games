// SCRATCH (cmp/BOSS): GATE 2 loop for one config; city-boss fight: per-5 s HP, damage by kind, healing. Knobs P3_MUL/MAIN_MUL.
//   node trace.ts <titan> <biome> <seed> <fresh|full>
import type { BiomeId, RunMeta, TitanId, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META } from '../../../../src/core/types.ts';
import { SIM_HZ } from '../../../../src/core/config.ts';
const wm = await import('../../../../src/core/world.ts');
const dm = await import('../../../../src/upgrades/draft.ts');
const bm = await import('../../../bot.ts');
const um = await import('../../../../src/data/upgrades.ts');
const bo = await import('../../../../src/ai/bosses/index.ts') as unknown as { DIFF: { mainDmgMul: number; mainP3Mul: number } };
for (const [e, k] of [['GAP_MUL', 'mainGapMul'], ['P3GAP_MUL', 'mainP3GapMul']] as const) if (process.env[e]) (bo as any).DIFF[k] = Number(process.env[e]);
if (process.env.P3_MUL) bo.DIFF.mainP3Mul = Number(process.env.P3_MUL);
if (process.env.MAIN_MUL) bo.DIFF.mainDmgMul = Number(process.env.MAIN_MUL);
const [titan, biome, seedS, metaS] = process.argv.slice(2);
const locked = um.UPGRADES.filter((u) => u.locked).map((u) => u.id).sort();
const META: RunMeta = metaS === 'full' ? { unlocked: locked.slice(), perk: null, palette: 0, reviveUsed: false } : { ...EMPTY_RUN_META, unlocked: [] };
const w: World = wm.createWorld({ titan: titan as TitanId, biome: biome as BiomeId, seed: Number(seedS) >>> 0, meta: META });
let bucket = -1, hurt: Record<string, number> = {}, heal = 0, hp0 = 0;
const flush = () => { if (bucket >= 0) console.log(`t ${bucket * 5}-${bucket * 5 + 5} P${w.boss?.phase ?? '-'} hp ${hp0.toFixed(2)}->${(w.titan.hp / w.titan.maxHp).toFixed(2)} heal ${heal.toFixed(2)} hurt ${Object.entries(hurt).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' ')}`); };
for (let i = 0; i < 13 * 60 * SIM_HZ && !w.run.result; i++) {
  let g = 0;
  while (dm.hasPendingDraft(w) && g++ < 200) {
    const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : dm.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!offer || !offer.length) break;
    dm.pickUpgrade(w, bm.botPickUpgrade(w, offer));
  }
  wm.stepWorld(w, bm.botInput(w));
  const b = w.boss && w.boss.alive && w.boss.role === 'main' ? w.boss : null;
  if (!b) continue;
  const k = Math.floor(w.t / 5);
  if (k !== bucket) { flush(); bucket = k; hurt = {}; heal = 0; hp0 = w.titan.hp / w.titan.maxHp; }
  for (const e of w.events) {
    if (e.type === 'titanHurt') hurt[e.src] = (hurt[e.src] ?? 0) + e.dmg / w.titan.maxHp;
    if (e.type === 'titanHeal') heal += e.amount / w.titan.maxHp;
  }
}
flush();
console.log(`TRACE ${titan}/${biome}/${seedS}/${metaS} ${w.run.result} @${w.t.toFixed(1)} maxHp ${w.titan.maxHp} rank ${w.titan.rank}`);
