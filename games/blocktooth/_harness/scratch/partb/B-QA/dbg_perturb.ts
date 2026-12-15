import { loadSim, runMatch } from '../../../vs/vsrun.ts';
const e = await loadSim(); if (e) { console.log(e); process.exit(2); }
const base = { seed: 1337, biome: 'grideast' as const, lineup: ['molo','voltkite','hearthback','briarwick'] as any, level: 'regular' as const, driver: 'native' as const, maxS: 150, asserts: true };
const a = runMatch({ ...base, perturb: false });
const b = runMatch({ ...base, perturb: true });
console.log(a.checkpoints.length, a.checkpoints.map((h, i) => h === b.checkpoints[i] ? '=' : 'X').join(''));
