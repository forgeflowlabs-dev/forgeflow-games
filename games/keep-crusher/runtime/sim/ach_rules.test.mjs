// Keep Crusher achievements: achievements.json == the JS defs, every slug has a trigger in ach_rules.js that FIRES on the right play
// and stays QUIET otherwise, main.js wires every trigger, and old saves (no achStats) still load.   node runtime/sim/ach_rules.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from './ach_rules.js';
import { ACH_DEFS } from '../data/achievement_defs.js';
import { loadProfile, createDefaultProfile } from './scoring.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const mainSrc = fs.readFileSync(path.join(root, 'runtime', 'main.js'), 'utf8');
const uiSrc = fs.readFileSync(path.join(root, 'runtime', 'ui', 'hud_and_screens.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const has = (l, s) => l.includes(s);
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };

// ---- the two lists agree; the seeder's fields are valid
ok(JSON.stringify(ACH_DEFS) === JSON.stringify(json.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }))), 'JS defs equal achievements.json');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length, 'slugs unique');
ok(JSON.stringify(R.ALL.slice().sort()) === JSON.stringify(slugs.slice().sort()), 'rules module covers exactly the published slugs');
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(a.secret === false && a.name && a.description && a.name.length <= 80 && a.description.length <= 240, 'text/secret ' + a.slug);
}

// ---- every slug fires on the right play and stays quiet on the wrong one
const E = R.ENGINE_IDS, P = R.PAYLOAD_IDS;
ok(E.length === 6 && P.length === 9, 'arsenal is 6 launchers / 9 payloads (descriptions say so)');
// first_shot
ok(has(R.shot(null, 'campaign', 'trebuchet', 'boulder').slugs, 'first_shot'), 'fires: first_shot (campaign)');
ok(has(R.shot(null, 'skirmish', 'trebuchet', 'boulder').slugs, 'first_shot') && has(R.shot(null, 'architect_test', 'trebuchet', 'boulder').slugs, 'first_shot'), 'fires: first_shot (skirmish, test siege)');
ok(!R.shot(null, 'duel_online', 'trebuchet', 'boulder').slugs.length, 'quiet: first_shot in an online duel');
// all_launchers / all_payloads accumulate across shots, and stay quiet until the last one
let st = null, last;
for (const e of E.slice(0, -1)) { last = R.shot(st, 'campaign', e, 'boulder'); st = last.stats; ok(!has(last.slugs, 'all_launchers'), 'quiet: all_launchers before the last launcher (' + e + ')'); }
last = R.shot(st, 'campaign', E[E.length - 1], 'boulder'); ok(has(last.slugs, 'all_launchers'), 'fires: all_launchers on the 6th launcher');
ok(!has(last.slugs, 'all_payloads'), 'quiet: all_payloads with only boulder fired');
st = null; for (const p of P.slice(0, -1)) { last = R.shot(st, 'campaign', 'trebuchet', p); st = last.stats; ok(!has(last.slugs, 'all_payloads'), 'quiet: all_payloads before the last payload (' + p + ')'); }
last = R.shot(st, 'campaign', 'trebuchet', P[P.length - 1]); ok(has(last.slugs, 'all_payloads'), 'fires: all_payloads on the 9th payload');
ok(!has(R.shot(last.stats, 'campaign', 'trebuchet', 'boulder').slugs, 'all_launchers'), 'quiet: all_launchers with 1 launcher');
// shots in an online duel never count toward the collection; junk ids never count
st = R.shot(null, 'duel_online', 'bombard', 'drill').stats; ok(!st.enginesFired.length && !st.payloadsFired.length, 'quiet: duel shots do not fill the collection');
st = R.shot(null, 'campaign', 'nope', 'nada').stats; ok(!st.enginesFired.length && !st.payloadsFired.length, 'quiet: unknown ids ignored');
// old save with no / broken achStats
ok(R.normalizeStats(undefined).enginesFired.length === 0 && R.normalizeStats({ enginesFired: 'x' }).enginesFired.length === 0 && R.normalizeStats({ enginesFired: ['a', 1] }).enginesFired.length === 1, 'normalizeStats copes with old / bad data');
// first_keystone
ok(has(R.keystone(true), 'first_keystone') && !R.keystone(false).length && !R.keystone(undefined).length, 'first_keystone fires on a keystone only');
// combos
ok(!R.combo(2).length && R.combo(3).join() === 'combo_3', 'combo_3 fires at 3, quiet at 2');
ok(R.combo(7).join() === 'combo_3' && R.combo(8).join() === 'combo_3,combo_8', 'combo_8 fires at 8, quiet at 7');
ok(R.combo(11).length === 2 && R.combo(12).join() === 'combo_3,combo_8,combo_12', 'combo_12 fires at 12, quiet at 11');
// payload_ability
ok(has(R.ability(true), 'payload_ability') && !R.ability(false).length, 'payload_ability fires on an activated ability, quiet on a fast-forward tap');
// bosses
ok(R.entityDefeated('campaign', 'iron_king', true).join() === 'iron_king', 'iron_king fires');
ok(R.entityDefeated('campaign', 'crown_vault', true).join() === 'boss_vault', 'boss_vault fires');
ok(!R.entityDefeated('campaign', 'iron_king', false).length && !R.entityDefeated('campaign', 'guard', true).length, 'quiet: not a boss / unknown boss');
ok(!R.entityDefeated('duel_local', 'iron_king', true).length && !R.entityDefeated('architect_test', 'crown_vault', true).length, 'quiet: bosses in duels / your own test castle');
// first_victory
ok(has(R.victory('campaign'), 'first_victory') && has(R.victory('skirmish'), 'first_victory'), 'first_victory fires on a campaign / skirmish win');
ok(!R.victory('architect_test').length && !R.victory('duel_local').length, 'quiet: first_victory on a test siege / duel');
// progress: stars, three-star, regions
const stars = (n, v) => { const o = {}; for (let i = 1; i <= n; i++) o['op_' + String(i).padStart(2, '0')] = v; return o; };
ok(!R.progress({}).length && !R.progress(null).length && !R.progress(undefined).length, 'quiet: progress on an empty save');
ok(R.progress({ op_01: 1 }).join() === 'first_victory', 'first_victory from one 1-star op, nothing else');
ok(has(R.progress({ op_03: 3 }), 'three_star_op') && !has(R.progress({ op_03: 2, op_04: 2 }), 'three_star_op'), 'three_star_op fires on a 3, quiet on 2s');
const ms = (n) => R.progress(n);
ok(!has(ms({ op_01: 3, op_02: 3, op_03: 3 }), 'stars_10') && has(ms({ op_01: 3, op_02: 3, op_03: 3, op_04: 1 }), 'stars_10'), 'stars_10: quiet at 9, fires at 10');
ok(!has(ms(stars(8, 3)), 'stars_25') && has(ms(stars(9, 3)), 'stars_25') && !has(ms(stars(8, 3)), 'stars_45'), 'stars_25: quiet at 24, fires at 27 (3-star x9)');
{ const s24 = stars(12, 2); ok(!has(ms(s24), 'stars_25') && has(ms({ ...s24, op_13: 1 }), 'stars_25'), 'stars_25 boundary 24 -> 25'); }
{ const s44 = stars(14, 3); s44.op_15 = 1; s44.op_16 = 1; /* 42+2 = 44 */ ok(!has(ms(s44), 'stars_45') && has(ms({ ...s44, op_16: 2 }), 'stars_45'), 'stars_45 boundary 44 -> 45'); }
{ const s = stars(20, 3); s.op_20 = 2; ok(!has(ms(s), 'stars_60') && has(ms(stars(20, 3)), 'stars_60'), 'stars_60: quiet at 59, fires at 60'); }
for (const [region, ops] of Object.entries(R.REGIONS)) {
  const all = {}; ops.forEach((n) => (all['op_' + String(n).padStart(2, '0')] = 1));
  ok(has(ms(all), 'region_' + region), 'fires: region_' + region);
  const miss = { ...all }; delete miss['op_' + String(ops[2]).padStart(2, '0')]; ok(!has(ms(miss), 'region_' + region), 'quiet: region_' + region + ' with one op unwon');
  const zero = { ...all, ['op_' + String(ops[0]).padStart(2, '0')]: 0 }; ok(!has(ms(zero), 'region_' + region), 'quiet: region_' + region + ' with a 0-star op');
  ok(Object.keys(R.REGIONS).filter((r) => r !== region).every((r) => !has(ms(all), 'region_' + r)), 'quiet: other regions when only ' + region + ' is won');
}
// region op ranges match the real campaign data
const camp = fs.readFileSync(path.join(root, 'runtime', 'data', 'campaign_levels.js'), 'utf8');
for (const [region, ops] of Object.entries(R.REGIONS)) for (const n of ops) {
  const m = camp.match(new RegExp("opNumber: " + n + ",\\s*\\n\\s*regionId: '(\\w+)'")) || camp.match(new RegExp("id: 'op_" + String(n).padStart(2, '0') + "',[\\s\\S]{0,80}?regionId: '(\\w+)'"));
  ok(m && m[1] === region, 'op ' + n + ' is in region ' + region + ' in campaign_levels.js (found ' + (m && m[1]) + ')');
}
// workshop
ok(has(R.workshop('upgrade', { ok: true }), 'workshop_upgrade'), 'fires: workshop_upgrade');
ok(!R.workshop('upgrade', { ok: false }).length && !R.workshop('engine', { ok: true }).length && !R.workshop('perk', { ok: true }).length && !R.workshop('upgrade', undefined).length, 'quiet: failed purchase / non-upgrade purchase');
// architect
ok(has(R.architectTest('architect_test'), 'architect_build') && !R.architectTest('campaign').length, 'architect_build fires for a test siege only');
ok(has(R.architectShare(), 'architect_share'), 'fires: architect_share');

// ---- the game wires every trigger
for (const call of ['ACHR.shot(', 'ACHR.keystone(', 'ACHR.combo(', 'ACHR.ability(', 'ACHR.entityDefeated(', 'ACHR.victory(', 'ACHR.progress(', 'ACHR.workshop(', 'ACHR.architectTest(', 'ACHR.architectShare(']) ok(mainSrc.includes(call), 'main.js calls ' + call);
ok(/createAchievements\(\{ game: 'keep-crusher'/.test(mainSrc), 'game key is keep-crusher');
ok(/onShareCodeCopied\?\.\(\)/.test(uiSrc) && /onOpenAchievements\?\.\(\)/.test(uiSrc), 'ui calls the share + panel callbacks');

// ---- save compatibility: same key, old saves load, new field defaults
const mem = (v) => ({ getItem: () => v, setItem() {} });
const old = createDefaultProfile(); delete old.achStats; old.crownGold = 1234; old.campaignStars = { op_01: 2 };
const loaded = loadProfile(mem(JSON.stringify(old)));
ok(loaded.crownGold === 1234 && loaded.campaignStars.op_01 === 2, 'old save keeps its data');
ok(R.normalizeStats(loaded.achStats).enginesFired.length === 0, 'old save: achStats defaults to empty');
ok(has(R.progress(loaded.campaignStars), 'first_victory'), 'old save with a won op credits first_victory at load');
ok(/forgeflow_keep_crusher_save_v1/.test(fs.readFileSync(path.join(here, 'scoring.js'), 'utf8')), 'save key unchanged');

console.log(`achievements: ${pass} passed, ${fail} failed (${json.length} slugs)`);
process.exit(fail ? 1 : 0);
