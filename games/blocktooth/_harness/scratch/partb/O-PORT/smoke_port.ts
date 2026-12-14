import { vsWorldPort, VS_MATCH_TICKS, vsStartInfo } from '../../../../src/net/simport.ts';
import { NET_PROTO, SEATS, INPUT_BYTES, type Frame } from '../../../../src/net/proto.ts';
const seed = Number(process.argv[2] ?? 1337), ticksArg = Number(process.argv[3] ?? 3000);
const start = vsStartInfo({ proto: NET_PROTO, build: 'x', matchId: 'm', seed, biome: 'grideast',
  seats: ['molo', 'voltkite', 'hearthback', 'briarwick'].map((t, i) => ({ kind: 'bot' as const, peer: null, name: 'B' + i, titan: t })) });
const sim = vsWorldPort();
const w = sim.create(start);
const f: Frame = { tick: 0, lateMask: 0, botMask: 15, inputs: new Uint8Array(SEATS * INPUT_BYTES) };
let t0 = performance.now(), hs = 0;
const cps: string[] = [];
for (let i = 1; i <= ticksArg && !sim.ended(w); i++) {
  f.tick = i; sim.step(w, f);
  if (i % 30 === 0) { const a = performance.now(); const h = sim.hash(w); hs += performance.now() - a; if (i % 600 === 0) cps.push(i + ':' + h.toString(16)); }
}
const ms = performance.now() - t0;
console.log(`ticks ${w.tick} ended=${sim.ended(w)} step+hash ${ms.toFixed(0)} ms (${(ms / w.tick).toFixed(2)} ms/tick), hash total ${hs.toFixed(0)} ms (${(hs / (w.tick / 30)).toFixed(2)} ms/call)`);
console.log(cps.join(' '));
console.log('enemies', w.enemies.length, 'alive', w.enemies.filter((e) => e.alive).length, 'VS_MATCH_TICKS', VS_MATCH_TICKS);
if (sim.ended(w)) console.log(JSON.stringify(sim.standings(w, f)));
