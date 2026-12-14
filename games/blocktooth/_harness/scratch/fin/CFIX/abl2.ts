// SCRATCH (CFIX): probe_balance with the VOLT grounding knobs set at runtime (GE = VOLT.groundEvery, GL = VOLT.groundLife).
const V = await import('../../../../src/titans/kits/voltkite.ts');
if (process.env.GE) V.VOLT.groundEvery = Number(process.env.GE);
if (process.env.GL) V.VOLT.groundLife = Number(process.env.GL);
console.log(`CFIX abl2: groundEvery ${V.VOLT.groundEvery} groundLife ${V.VOLT.groundLife}`);
await import('../../../probe_balance.ts');
export {};
