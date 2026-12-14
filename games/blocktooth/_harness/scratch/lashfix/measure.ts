// reach per titan per Size/level (node _harness/scratch/lashfix/measure.ts)
const WM = await import('../../../src/core/world.ts');
const TM = await import('../../../src/titans/titansim.ts');
const CFG = await import('../../../src/core/config.ts');
const kits: Record<string, any> = {
  molo: await import('../../../src/titans/kits/molo.ts'),
  hearthback: await import('../../../src/titans/kits/hearthback.ts'),
  voltkite: await import('../../../src/titans/kits/voltkite.ts'),
  briarwick: await import('../../../src/titans/kits/briarwick.ts'),
};
const rows: string[] = [];
for (const id of ['molo', 'hearthback', 'voltkite', 'briarwick']) {
  for (const [rank, level] of [[0,1],[0,3],[0,6],[1,7],[1,15],[2,16],[3,27],[4,35]] as const) {
    const w = WM.createWorld({ titan: id as any, biome: 'grideast', seed: 7 });
    TM.growToRank(w, rank, level);
    // settle height
    const T = w.titan;
    T.height = CFG.titanHeightAt(T.rank, T.level);
    const r = kits[id].reach(w);
    rows.push(`${id.padEnd(11)} rank${T.rank} LV${String(T.level).padStart(2)} H=${T.height.toFixed(2).padStart(6)} radius=${T.radius.toFixed(2).padStart(5)} reach=${r.toFixed(2).padStart(7)} m = ${(r/T.height).toFixed(2)} H`);
  }
}
console.log(rows.join('\n'));
