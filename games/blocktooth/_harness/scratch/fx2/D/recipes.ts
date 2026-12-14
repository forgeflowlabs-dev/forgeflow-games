export {};
const { EVOLUTIONS } = await import('../../../../src/data/evolutions.ts');
const { UPGRADE_BY_ID, UPGRADES } = await import('../../../../src/data/upgrades.ts');
for (const r of EVOLUTIONS) { const e = UPGRADE_BY_ID[r.id], b = UPGRADE_BY_ID[r.base], w = UPGRADE_BY_ID[r.with];
  console.log(r.id.padEnd(28), (e.titan ?? '-').padEnd(9), e.locked ? 'L' : ' ', 'base', r.base, b.rarity, b.titan ?? '-', b.maxStacks, b.locked?'L':'', b.minRank ?? 0, '| with', r.with, w.rarity, w.titan ?? '-', w.locked?'L':'', w.minRank ?? 0); }
console.log('pool size', UPGRADES.length);
