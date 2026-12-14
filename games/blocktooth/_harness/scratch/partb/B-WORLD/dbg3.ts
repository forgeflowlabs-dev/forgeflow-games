const world = await import('../../../../src/core/world.ts');
const players = await import('../../../../src/core/players.ts');
const proj = await import('../../../../src/combat/projectiles.ts');
const pvp = await import('../../../../src/combat/pvp.ts');
const w: any = world.createWorld({ mode: 'vs', players: [{ titan: 'molo' }, { titan: 'voltkite' }, { titan: 'hearthback' }], biome: 'grideast', seed: 1337, view: 0 });
w.cheats.noSpawns = true;
for (let i = 0; i < 165; i++) world.stepWorldN(w, []);
const B = w.city.bounds; const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
for (const [i, x, z] of [[0, cx + 20, cz], [1, cx + 80, cz], [2, cx + 400, cz + 400]] as const) { const T = w.players[i].titan; T.x = T.px = x; T.z = T.pz = z; }
console.log('radius', w.players[1].titan.radius, 'phase', w.vs.phase, 'prot', w.players[1].vs.spawnProtT);
players.withPlayer(w, 0, () => proj.spawnProjectile(w, { owner: 'titan', kind: 'seed', x: cx + 24, z: cz, y: 8, vx: 60, vz: 0, dmg: 5, life: 3, crit: false }));
const pr = w.projectiles[w.projectiles.length - 1];
for (let i = 0; i < 40; i++) { world.stepWorldN(w, []); if (i % 4 === 0) console.log(i, 'proj', pr.alive, pr.x.toFixed(1), 'q', Array.from(pvp.peekPvp(w)).length, 'T1', w.players[1].titan.x.toFixed(1)); }
