// SCRATCH (VOLT lane): probe_balance with VOLT knobs set at runtime from env VK="key=val,key=val" (keys of VOLT).
const V = await import('../../../../src/titans/kits/voltkite.ts');
const spec = process.env.VK ?? '';
for (const kv of spec.split(',').filter(Boolean)) {
  const [k, v] = kv.split('=');
  if (!(k in V.VOLT)) throw new Error('unknown VOLT knob ' + k);
  (V.VOLT as Record<string, number>)[k] = Number(v);
}
console.log(`VOLT vb: ${JSON.stringify(V.VOLT)}`);
await import('../../../probe_balance.ts');
export {};
