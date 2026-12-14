export {};
// BAL scratch: damage attribution for the GATE 2 bot (harness only, reads the world).
// node dmg.ts --meta fresh|full [--titans a,b] [--biomes x,y] [--seed 1337]
import type { World, TitanId, BiomeId } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, TITAN_IDS, BIOME_IDS } from '../../../../src/core/types.ts';
const wm = await import('../../../../src/core/world.ts');
const dm = await import('../../../../src/upgrades/draft.ts');
const bm = await import('../../../bot.ts');
const um = await import('../../../../src/data/upgrades.ts');
const argv = process.argv.slice(2);
const arg = (n: string, d: string | null = null) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const meta = arg('meta', 'fresh');
const locked = um.UPGRADES.filter((u) => u.locked).map((u) => u.id).sort();
const RUN_META = meta === 'full' ? { ...EMPTY_RUN_META, unlocked: locked } : { ...EMPTY_RUN_META, unlocked: [] as string[] };
const titans = (arg('titans') ?? TITAN_IDS.join(',')).split(',') as TitanId[];
const biomes = (arg('biomes') ?? BIOME_IDS.join(',')).split(',') as BiomeId[];
const seed = Number(arg('seed', '1337'));
const policy = arg('policy', 'bot');
for (const titan of titans) for (const biome of biomes) {
  const w: World = wm.createWorld({ titan, biome, seed, meta: { ...RUN_META, unlocked: RUN_META.unlocked.slice() } });
  const bySrc: Record<string, number> = {}; const byPh: Record<string, number> = {}; const minHp: Record<string, number> = {};
  let shieldAbs = 0, heal = 0, hits = 0;
  for (let i = 0; i < 740 * 30 && !w.run.result; i++) {
    let g = 0;
    while (dm.hasPendingDraft(w) && g++ < 200) {
      const chest = w.upgrades.chestDrafts > 0;
      const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : dm.rollOffer(w, chest);
      dm.pickUpgrade(w, bm.botPickUpgrade(w, offer));
    }
    const sh0 = w.upgrades.shield;
    wm.stepWorld(w, bm.botInput(w));
    const b = w.boss;
    const ph = (b && b.alive) ? (b.role === 'main' ? 'main' : 'gate') + (b.role === 'main' ? '' : '') : 'R' + w.titan.rank;
    if (w.upgrades.shield < sh0) shieldAbs += sh0 - w.upgrades.shield;
    for (const ev of w.events) {
      if (ev.type === 'titanHurt') { hits++; bySrc[ev.src] = (bySrc[ev.src] ?? 0) + ev.dmg; byPh[ph] = (byPh[ph] ?? 0) + ev.dmg; }
      else if (ev.type === 'titanHeal') heal += (ev as any).amount;
    }
    const f = w.titan.hp / w.titan.maxHp;
    minHp[ph] = Math.min(minHp[ph] ?? 1, f);
  }
  const fmt = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v.toFixed(0)}`).join(' ');
  const fm = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k}:${(v * 100).toFixed(0)}%`).join(' ');
  console.log(`${titan}/${biome} ${w.run.result ?? 'timeout'} @${w.t.toFixed(0)} maxHp ${w.titan.maxHp.toFixed(0)} taken ${w.titan.damageTaken.toFixed(0)} hits ${hits} shieldAbs ${shieldAbs.toFixed(0)} heal ${heal.toFixed(0)}`);
  console.log(`   src ${fmt(bySrc)}\n   phase ${fmt(byPh)}\n   minHp ${fm(minHp)}`);
}
