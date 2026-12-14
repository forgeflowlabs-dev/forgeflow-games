export {};
// VOLT lane scratch: run probe_balance with VOLT knobs overridden at runtime (same module instance the sim uses).
// node _harness/scratch/fb3/VOLT/sweep.ts detCdS=7.5,detDmg=90 --sets P-human --titans voltkite --seeds 1,2 --json x.json
const [spec, ...rest] = process.argv.slice(2);
const { VOLT } = await import('../../../../src/titans/kits/voltkite.ts');
const V = VOLT as unknown as Record<string, number>;
for (const kv of spec.split(',').filter(Boolean)) {
  const [k, v] = kv.split('=');
  if (!(k in V)) throw new Error(`unknown VOLT knob ${k}`);
  V[k] = Number(v);
}
console.log(`VOLT override: ${spec}`);
process.argv = [process.argv[0], 'probe_balance.ts', ...rest];
await import('../../../probe_balance.ts');
