import { vsWorldPort, vsStartInfo } from '../../../../src/net/simport.ts';
const st = vsStartInfo({ proto: 1, build: 'x', matchId: 'm', seed: 1337, biome: 'grideast', seats: ['molo','voltkite','hearthback','briarwick'].map((t,i)=>({kind:'bot' as const, peer:null, name:'b'+i, titan:t})) });
const p = vsWorldPort();
for (let i = 0; i < 4; i++) { const t0 = performance.now(); p.create(st); console.log('create ms', (performance.now()-t0).toFixed(0)); }
