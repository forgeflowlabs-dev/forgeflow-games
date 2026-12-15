// SCRATCH (cmp/BOSS): runtime what-if knobs from env, applied before any probe runs (module singletons).
//   DASHIN MAIN_MUL P3_MUL GAP_MUL P3GAP_MUL CHASE_FRAC SPL_RINGS SPL_PHASE
const bo = await import('../../../../src/ai/bosses/index.ts') as any;
const pk = await import('../../../../src/ai/bosses/parkade6.ts') as any;
const st = await import('../../../../src/ai/bosses/stencil1.ts') as any;
const c4 = await import('../../../../src/ai/bosses/caisson4.ts') as any;
const ig = await import('../../../../src/ai/bosses/irongully.ts') as any;
const E = process.env, n = (k: string) => Number(E[k]);
if (E.DASHIN) bo.DENIAL.dashInH = n('DASHIN');
if (E.MAIN_MUL) bo.DIFF.mainDmgMul = n('MAIN_MUL');
if (E.P3_MUL) bo.DIFF.mainP3Mul = n('P3_MUL');
if (E.GAP_MUL) bo.DIFF.mainGapMul = n('GAP_MUL');
if (E.P3GAP_MUL) bo.DIFF.mainP3GapMul = n('P3GAP_MUL');
if (E.CHASE_FRAC) pk.CHASE.frac = n('CHASE_FRAC');
if (E.SPL_RINGS) st.SPLASH.rings = n('SPL_RINGS');
if (E.GAP_ONLY) bo.DIFF.gapOnly = E.GAP_ONLY;
if (E.SPL_R2) st.SPLASH.ring2Mul = n('SPL_R2');
if (E.SPL_RPH) st.SPLASH.ringsPhase = n('SPL_RPH');
if (E.P6_CAD) pk.CADENCE_T.mul = n('P6_CAD');
if (E.IG_CAD) ig.CADENCE_T.mul = n('IG_CAD');
if (E.C4_CAD) c4.CADENCE.mul = n('C4_CAD');
if (E.SPL_PHASE) st.SPLASH.dashPhase = n('SPL_PHASE');
export const KNOBS = `DENIAL ${JSON.stringify(bo.DENIAL)} DIFF ${JSON.stringify(bo.DIFF)} CHASE ${JSON.stringify(pk.CHASE)} SPLASH ${JSON.stringify(st.SPLASH)} C4 ${JSON.stringify(c4.CADENCE)}`;
console.log('knobs: ' + KNOBS);
