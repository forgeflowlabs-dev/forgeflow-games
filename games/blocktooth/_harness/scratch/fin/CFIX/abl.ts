// SCRATCH (CFIX): GATE 2 attribution — revert ONE CFIX knob at runtime, then run probe_sim unchanged.
// CFIX_ABL: comma list of volt0 (VOLT.groundLife 0.5) | moat0 (DENIAL.moatWalkS 0 = the 0.6 H moat) | briar0 (no Size I lash floor)
const mode = process.env.CFIX_ABL ?? '';
const V = await import('../../../../src/titans/kits/voltkite.ts');
const B = await import('../../../../src/ai/bosses/index.ts');
const BR = await import('../../../../src/titans/kits/briarwick.ts');
if (mode.includes('volt0')) V.VOLT.groundLife = 0.5;
if (mode.includes('moat0')) B.DENIAL.moatWalkS = 0;
if (mode.includes('briar0')) BR.BRIAR.size1ReachM = 0;
console.log(`CFIX_ABL=${mode} groundLife ${V.VOLT.groundLife} moatWalkS ${B.DENIAL.moatWalkS} size1ReachM ${BR.BRIAR.size1ReachM}`);
await import('../../../probe_sim.ts');
export {};
