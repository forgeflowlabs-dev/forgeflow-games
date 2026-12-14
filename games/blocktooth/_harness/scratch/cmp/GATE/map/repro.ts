export {};
// scratch: replay probe_map fullRun(voltkite, whitestacks, 7) and dump events near the OVERLOAD XP miss
const world = await import('../../../../../src/core/world.ts');
const draft = await import('../../../../../src/upgrades/draft.ts');
const bot = await import('../../../../../_harness/bot.ts');
const obj = await import('../../../../../src/meta/objectives.ts');
const { xpToNext } = await import('../../../../../src/core/config.ts');
const [titan, biome, seed] = [process.argv[2] || 'voltkite', process.argv[3] || 'whitestacks', Number(process.argv[4] || 7)];
const w = world.createWorld({ titan: titan as any, biome: biome as any, seed });
let pend: any = null;
while (!w.run.result && w.t < 900) {
  while (draft.hasPendingDraft(w)) {
    const off = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    draft.pickUpgrade(w, bot.botPickUpgrade(w, off));
  }
  world.stepWorld(w, bot.botInput(w));
  const T = w.titan;
  if (pend && w.tick === pend.tick) {
    const sc = w.events.filter((e: any) => e.type === 'pickup');
    console.log(`t ${w.t.toFixed(2)} want xp ${pend.xp.toFixed(3)} (lv ${pend.lv}) now lv ${T.level} alive ${T.alive} pickups:`, JSON.stringify(sc).slice(0, 600));
    const q: any = w.pickups.find((x: any) => x.id === pend.pid);
    console.log(`  pickup ${pend.pid}: ${q ? `alive ${q.alive} xp ${q.xp} t ${q.t.toFixed(3)} magnet ${q.magnet} d ${Math.hypot(q.x - T.x, q.z - T.z).toFixed(2)} titan ${T.x.toFixed(1)},${T.z.toFixed(1)} R ${T.radius.toFixed(2)}` : 'gone'}`);
    console.log('  events:', w.events.map((e: any) => e.type).join(','));
    pend = null;
  }
  for (const e of w.events as any[]) if (e.type === 'objectiveDone' && e.kind === 'overloadSite') {
    pend = { tick: w.tick + 1, xp: obj.MAP_TUNE.overloadXpFrac * xpToNext(T.level), lv: T.level };
    const lp: any = w.pickups[w.pickups.length - 1];
    console.log(`  alive pickups ${w.pickups.filter((q: any) => q.alive).length} last id ${lp && lp.id} kind ${lp && lp.kind} xp ${lp && lp.xp} t ${lp && lp.t} magnet ${lp && lp.magnet} d ${lp && Math.hypot(lp.x - T.x, lp.z - T.z).toFixed(2)} nextId ${w.nextId} titan ${T.x.toFixed(1)},${T.z.toFixed(1)}`);
    pend.pid = lp && lp.id;
    console.log(`t ${w.t.toFixed(2)} overload done lv ${T.level} alive ${T.alive} events: ${w.events.map((x: any) => x.type).join(',')}`);
  }
}
console.log('end', w.run.result, w.t.toFixed(1));
