// VOLT lane scratch: boss damage attribution (b.data.by_<kind>) for one bot run, with VOLT knob overrides.
// node _harness/scratch/fb3/VOLT/attrib.ts <titan> <biome> <seed> [knob=v,...]
// DET_ONLY trick: detonation and wire-hazard dps share kind 'wire'; counts RECAST presses + wires blown to split them.
import type { BiomeId, TitanId, World } from '../../../../src/core/types.ts';
const { VOLT } = await import('../../../../src/titans/kits/voltkite.ts');
const { createWorld, stepWorld } = await import('../../../../src/core/world.ts');
const { hasPendingDraft, pickUpgrade, rollOffer } = await import('../../../../src/upgrades/draft.ts');
const { botInput, botPickUpgrade } = await import('../../../bot.ts');
const [titan, biome, seedS, spec] = process.argv.slice(2);
for (const kv of (spec ?? '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); (VOLT as unknown as Record<string, number>)[k] = Number(v); }
const w: World = createWorld({ titan: titan as TitanId, biome: biome as BiomeId, seed: Number(seedS) });
const fights: Record<string, unknown>[] = [];
let cur: { id: string; t0: number; det: number; blown: number; data: Record<string, number>; hp0: number } | null = null;
for (let i = 0; i < 13 * 60 * 30 && !w.run.result; i++) {
  let g = 0;
  while (hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer?.length ? w.upgrades.offer : rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o.length) break;
    pickUpgrade(w, botPickUpgrade(w, o));
  }
  stepWorld(w, botInput(w));
  const b = w.boss;
  if (b && b.alive && b.introT <= 0 && (!cur || cur.id !== b.id)) cur = { id: b.id, t0: w.t, det: 0, blown: 0, data: b.data as Record<string, number>, hp0: b.maxHp };
  if (cur) for (const e of w.events) if (e.type === 'wireDetonate') { cur.det++; cur.blown += e.pts.length / 4; }
  if (cur && (!b || !b.alive || b.id !== cur.id)) {
    const by = Object.fromEntries(Object.entries(cur.data).filter(([k]) => k.startsWith('by_')).map(([k, v]) => [k.slice(3), Math.round(100 * v / cur!.hp0)]));
    fights.push({ id: cur.id, ttk: Math.round(w.t - cur.t0), killed: !b || !b.alive, pctByKind: by, det: cur.det, blown: cur.blown, rank: w.titan.rank, lv: w.titan.level });
    cur = null;
  }
}
console.log(JSON.stringify({ titan, biome, seed: seedS, spec: spec ?? '', result: w.run.result, t: Math.round(w.t), fights }));
