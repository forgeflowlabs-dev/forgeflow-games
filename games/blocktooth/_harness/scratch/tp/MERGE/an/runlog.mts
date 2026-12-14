// scratch: one gate-bot run (probe_gatekeepers' matrix loop) with a build dump. node runlog.mts titan biome seed
const [titan, biome, seedS] = process.argv.slice(2);
const seed = Number(seedS);
const W = await import('../../../../../src/core/world.ts');
const D = await import('../../../../../src/upgrades/draft.ts');
const B = await import('../../../../bot.ts');
const T0 = await import('../../../../../src/core/types.ts');
const w = W.createWorld({ titan: titan as any, biome: biome as any, seed, meta: { ...T0.EMPTY_RUN_META, unlocked: [] } });
let next = 60, ovf = 0, drafts = 0;
const dump = (tag: string) => {
  const o = w.upgrades.owned; const ids = Object.keys(o).filter((k) => (o[k] ?? 0) > 0);
  console.log(`${tag} t=${w.t.toFixed(0)} LV ${w.titan.level} rank ${w.titan.rank} hp ${w.titan.hp.toFixed(0)}/${w.titan.maxHp.toFixed(0)} slots ${D.slotsUsed(w)} drafts ${drafts} ovf ${ovf} boss ${w.boss ? w.boss.id + ' ' + (100 * w.boss.hp / w.boss.maxHp).toFixed(0) + '%' : '-'}`);
  console.log('   ' + ids.map((k) => `${k}:${o[k]}`).join(' '));
};
while (!w.run.result && w.t < 780) {
  let g = 0;
  while (D.hasPendingDraft(w) && g++ < 200) {
    const off = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : D.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!off || !off.length) break;
    const p = B.botPickUpgrade(w, off); if (D.isOverflowReward(p)) ovf++; drafts++;
    D.pickUpgrade(w, p);
  }
  W.stepWorld(w, B.botInput(w));
  for (const e of w.events as any[]) if (e.type === 'bossSpawn' || e.type === 'bossDefeated' || e.type === 'gateDefeated' || e.type === 'gateSpawn') console.log(`  ev ${e.type} t=${w.t.toFixed(1)} LV ${w.titan.level}`);
  if (w.t >= next) { dump('@'); next += 60; }
}
dump(`END ${w.run.result}`);
