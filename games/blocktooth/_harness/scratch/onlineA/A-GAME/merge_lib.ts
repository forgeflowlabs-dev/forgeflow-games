import { mergeProfiles } from '../../../../src/net/portal.ts';
import { emptyProfile } from '../../../../src/meta/profile.ts';
const a = emptyProfile(), b = emptyProfile();
a.best['g_lw_early_closing'] = 1150; b.best['g_lw_early_closing'] = 1100;
a.best['g_crowd_control'] = 1500; b.best['g_crowd_control'] = 1800;
const m = mergeProfiles(a, b);
console.log('lowerIsBetter g_lw_early_closing', m.best['g_lw_early_closing'], '(expect 1100); higher g_crowd_control', m.best['g_crowd_control'], '(expect 1800)');
