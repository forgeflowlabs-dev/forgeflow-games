const world = await import('../../../../src/core/world.ts');
const w: any = world.createWorld({ mode: 'vs', players: [{ titan: 'molo' }, { titan: 'voltkite' }, { titan: 'hearthback' }], biome: 'grideast', seed: 1337, view: 0 });
for (let t = 0; t < 1500; t++) {
  world.stepWorldN(w, []);
  if (t % 300 === 299) {
    const own = [0, 1, 2].map((s) => w.pickups.filter((p: any) => p.alive && p.pslot === s).length);
    console.log(t, w.players.map((p: any) => `${p.titan.alive ? 'A' : 'D'} hp${p.titan.hp.toFixed(0)} k${p.titan.kills} L${p.titan.level} xp${p.titan.xp.toFixed(0)} pos${p.titan.x.toFixed(0)},${p.titan.z.toFixed(0)}`).join(' | '), 'pk', own.join('/'), 'enemies', w.enemies.filter((e: any) => e.alive).length);
  }
}
