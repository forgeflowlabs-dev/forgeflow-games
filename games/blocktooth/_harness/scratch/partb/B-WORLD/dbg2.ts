const world = await import('../../../../src/core/world.ts');
const players = await import('../../../../src/core/players.ts');
const enemies = await import('../../../../src/ai/enemies.ts');
const proj = await import('../../../../src/combat/projectiles.ts');
const w: any = world.createWorld({ mode: 'vs', players: [{ titan: 'molo' }, { titan: 'voltkite' }, { titan: 'hearthback' }], biome: 'grideast', seed: 1337, view: 0 });
w.cheats.noSpawns = true;
for (let i = 0; i < 165; i++) world.stepWorldN(w, []);
const B = w.city.bounds; const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
for (const [i, x, z] of [[0, cx, cz], [1, cx + 80, cz], [2, cx + 400, cz + 400]] as const) { const T = w.players[i].titan; T.x = T.px = x; T.z = T.pz = z; }
const en = players.withPlayer(w, 2, () => enemies.spawnEnemy(w, 'android', cx + 150, cz));
console.log('enemy', en.x, en.z, en.tslot);
players.withPlayer(w, 1, () => proj.spawnProjectile(w, { owner: 'titan', kind: 'seed', x: cx + 100, z: cz, vx: 60, vz: 0, dmg: 1e6, life: 3, crit: false }));
const pr = w.projectiles[w.projectiles.length - 1];
for (let i = 0; i < 40; i++) { world.stepWorldN(w, []); if (i % 5 === 0) console.log(i, 'proj', pr.alive, pr.x.toFixed(1), pr.z.toFixed(1), 'enemy', en.alive, en.x.toFixed(1), en.z.toFixed(1), en.hp.toFixed(1), 'ev', Array.from(w.events).map((e: any) => e.type + ':' + e.p).join(',')); }
