export {};
const WM = await import('../../../../src/core/world.ts');
const DR = await import('../../../../src/upgrades/draft.ts');
const { EVO_ROWS_OF_PART } = await import('../../../../src/data/evolutions.ts');
for (const lv of [26, 27]) {
  const w = WM.createWorld({ titan: 'briarwick', biome: 'grideast', seed: 5 });
  w.cheats.noSpawns = true; w.meta.unlocked = [];
  (w.titan as any).level = lv; (w.titan as any).rank = lv >= 27 ? 3 : 2;
  let rec = 0, cards = 0, withAny = 0; const cnt: Record<string, number> = {};
  for (let i = 0; i < 2000; i++) { w.upgrades.offer = null; w.upgrades.pendingDrafts = 1; const o = DR.rollOffer(w, false); cards += o.length; let a = false; for (const id of o) if (EVO_ROWS_OF_PART[id]) { rec++; a = true; cnt[id] = (cnt[id] ?? 0) + 1; } if (a) withAny++; }
  console.log(`LV${lv} late=${JSON.stringify(DR.lateCall(w))} recipe-card share ${(100 * rec / cards).toFixed(1)}% · drafts with >=1 recipe card ${(100 * withAny / 2000).toFixed(1)}%`, JSON.stringify(cnt));
}
