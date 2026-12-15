// Crater Kings achievements: achievements.json == the JS defs, every slug FIRES on the right play and stays QUIET otherwise,
// main.js wires every trigger, and the shared ffg_achievements.js module unlocks idempotently.   node runtime/sim/ach_rules.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from './ach_rules.js';
import { ACH_DEFS } from '../data/achievement_defs.js';
import { WEAPON_ORDER } from '../data/weapons.js';
import { CAMPAIGN_MISSIONS } from './progression.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const mainSrc = fs.readFileSync(path.join(root, 'runtime', 'main.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };

// ---- lists agree, seeder fields valid, mix is right
ok(JSON.stringify(ACH_DEFS) === JSON.stringify(json.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }))), 'JS defs equal achievements.json');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length, 'slugs unique');
ok(json.length >= 16 && json.length <= 26, 'count 16..26 (' + json.length + ')');
ok(JSON.stringify(R.ALL.slice().sort()) === JSON.stringify(slugs.slice().sort()), 'rules module ALL == published slugs');
const tiers = {}; for (const a of json) tiers[a.tier] = (tiers[a.tier] || 0) + 1;
ok(tiers.diamond >= 1 && tiers.diamond <= 3, 'diamond 1..3');
ok(json.filter((a) => a.secret).length >= 2 && json.filter((a) => a.secret).length <= 3, 'secret 2..3');
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(typeof a.secret === 'boolean' && a.name && a.description && a.name.length <= 40 && a.description.length <= 240 && /[.]$/.test(a.description), 'text ' + a.slug);
  ok(Object.keys(a).sort().join() === 'description,name,points,secret,slug,tier', 'fields ' + a.slug);
  ok(!/\b(bots?|ai|cpu|computer|a\.i\.)\b/i.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
}

// ---- helpers to build volley reports
const mk = (seat, team, x = 0, z = 0) => ({ seat, team, x, y: 0, z, hp: 100, maxHp: 100 });
const T2 = [mk(0, 0, 0, 0), mk(1, 1, 50, 0)];
const rep = (events, launches = [], tanks = T2, modeId = 'solo') => ({ modeId, tanksBefore: tanks, launches, events });
const hit = (o) => ({ seat: 1, team: 1, dmg: 20, isDirect: false, isSelf: false, posthumous: false, armorZone: 'side', ...o });
const imp = (hits, o = {}) => ({ type: 'impact', seat: 0, team: 0, weaponId: 'standard', x: 50, z: 0, hits, ...o });
const fires = (rp, slug, kind = 'solo', stats) => R.volley(rp, 0, kind, rp.modeId, stats).slugs.includes(slug);
const L = (w) => ({ seat: 0, weaponId: w });

// first_shot
ok(fires(rep([], [L('standard')]), 'first_shot'), 'fires first_shot');
ok(!fires(rep([], [{ seat: 1, weaponId: 'standard' }]), 'first_shot'), 'quiet first_shot: only the rival fired');
ok(!fires(rep([], [L('standard')]), 'first_shot', 'passplay') && !fires(rep([], [L('standard')]), 'first_shot', 'tutorial'), 'quiet first_shot in pass & play / tutorial');
ok(fires(rep([], [L('standard')]), 'first_shot', 'online'), 'fires first_shot online');
// first_hit
ok(fires(rep([imp([hit({ isDirect: true })])]), 'first_hit'), 'fires first_hit');
ok(!fires(rep([imp([hit({})])]), 'first_hit'), 'quiet first_hit on a splash hit');
ok(!fires(rep([imp([hit({ isDirect: true, isSelf: true, seat: 0, team: 0 })])]), 'first_hit'), 'quiet first_hit on yourself');
ok(!fires(rep([imp([hit({ isDirect: true })], { seat: 1, team: 1 })]), 'first_hit'), 'quiet first_hit when the rival fired');
// team mode: ally is not an opponent
const T4 = [mk(0, 0), mk(1, 1, 50), mk(2, 0, 5), mk(3, 1, 55)];
ok(!fires(rep([imp([hit({ isDirect: true, seat: 2, team: 0 })])], [], T4, 'team_2v2'), 'first_hit'), 'quiet first_hit on a teammate');
ok(fires(rep([imp([hit({ isDirect: true, seat: 3, team: 1 })])], [], T4, 'team_2v2'), 'first_hit'), 'fires first_hit on a team rival');
// first_kill / multi_kill / magma_kill
const kill = (seat, o = {}) => ({ type: 'destroyed', seat, killerSeat: 0, cause: 'shell', lavaKill: false, ...o });
ok(fires(rep([kill(1)]), 'first_kill'), 'fires first_kill');
ok(!fires(rep([kill(1, { killerSeat: 1 })]), 'first_kill'), 'quiet first_kill when the rival got the kill');
ok(!fires(rep([kill(0)]), 'first_kill'), 'quiet first_kill on your own destruction');
ok(!fires(rep([kill(2)], [], T4, 'team_2v2'), 'first_kill'), 'quiet first_kill on a teammate');
const T3 = [mk(0, 0), mk(1, 1), mk(2, 2)];
ok(fires(rep([kill(1), kill(2)], [], T3, 'ffa'), 'multi_kill'), 'fires multi_kill (2 in one volley)');
ok(!fires(rep([kill(1)], [], T3, 'ffa'), 'multi_kill'), 'quiet multi_kill with 1 kill');
ok(fires(rep([kill(1, { cause: 'lava', lavaKill: true })]), 'magma_kill'), 'fires magma_kill');
ok(!fires(rep([kill(1)]), 'magma_kill'), 'quiet magma_kill on a shell kill');
// rear_crit / sniper
ok(fires(rep([imp([hit({ armorZone: 'rear' })])]), 'rear_crit'), 'fires rear_crit');
ok(!fires(rep([imp([hit({ armorZone: 'front' })])]), 'rear_crit'), 'quiet rear_crit on a front hit');
ok(fires(rep([imp([hit({ isDirect: true })], { x: 85 })]), 'sniper'), 'fires sniper at 85 m');
ok(!fires(rep([imp([hit({ isDirect: true })], { x: 84 })]), 'sniper'), 'quiet sniper at 84 m');
ok(!fires(rep([imp([hit({ isDirect: false })], { x: 120 })]), 'sniper'), 'quiet sniper on a splash hit');
// self_hit / last_gasp
ok(fires(rep([imp([hit({ seat: 0, team: 0, isSelf: true })])]), 'self_hit'), 'fires self_hit');
ok(!fires(rep([imp([hit({})])]), 'self_hit'), 'quiet self_hit on a rival hit');
ok(fires(rep([imp([hit({ posthumous: true })])]), 'last_gasp'), 'fires last_gasp');
ok(!fires(rep([imp([hit({})])]), 'last_gasp'), 'quiet last_gasp on a normal hit');
// rust_out
ok(fires(rep([kill(0, { killerSeat: null, cause: 'rust' })]), 'rust_out'), 'fires rust_out');
ok(!fires(rep([kill(1, { killerSeat: null, cause: 'rust' })]), 'rust_out'), 'quiet rust_out when the rival rusts');
// pit_trap
const fall = (o) => ({ type: 'hazard_damage', kind: 'fall', seat: 1, attackerSeat: 0, dmg: 6, ...o });
ok(fires(rep([fall()]), 'pit_trap'), 'fires pit_trap');
ok(!fires(rep([fall({ seat: 0 })]), 'pit_trap'), 'quiet pit_trap when you fall');
ok(!fires(rep([fall({ attackerSeat: 1 })]), 'pit_trap'), 'quiet pit_trap when the rival caused it');
ok(!fires(rep([fall({ kind: 'rust' })]), 'pit_trap'), 'quiet pit_trap on a rust hazard');
// depot_boom / crate_grab
ok(fires(rep([{ type: 'structure_destroyed', kind: 'fuel_depot', attackerSeat: 0 }]), 'depot_boom'), 'fires depot_boom');
ok(!fires(rep([{ type: 'structure_destroyed', kind: 'bunker', attackerSeat: 0 }]), 'depot_boom'), 'quiet depot_boom on a bunker');
ok(!fires(rep([{ type: 'structure_destroyed', kind: 'fuel_depot', attackerSeat: 1 }]), 'depot_boom'), 'quiet depot_boom when the rival did it');
ok(fires(rep([{ type: 'crate_pickup', seat: 0 }]), 'crate_grab'), 'fires crate_grab (blast pickup)');
ok(!fires(rep([{ type: 'crate_pickup', seat: 1 }]), 'crate_grab'), 'quiet crate_grab when the rival picked it');
ok(R.crateDriven({ id: 1 }, 'solo').join() === 'crate_grab' && !R.crateDriven(null, 'solo').length && !R.crateDriven({ id: 1 }, 'passplay').length, 'crate_grab (driven) fires / quiet');
// all_weapons accumulates across volleys
let st = null, last;
for (const w of WEAPON_ORDER.slice(0, -1)) { last = R.volley(rep([], [L(w)]), 0, 'solo', 'solo', st); st = last.stats; ok(!last.slugs.includes('all_weapons'), 'quiet all_weapons before the last shell (' + w + ')'); }
last = R.volley(rep([], [L(WEAPON_ORDER[WEAPON_ORDER.length - 1])]), 0, 'solo', 'solo', st); ok(last.slugs.includes('all_weapons'), 'fires all_weapons on the 5th shell');
ok(WEAPON_ORDER.length === 5, 'arsenal is 5 shells (description says five)');
ok(R.volley(rep([], [L('nope')]), 0, 'solo', 'solo', null).stats.weaponsFired.length === 0, 'quiet: unknown weapon id ignored');
ok(R.normalizeStats(undefined).weaponsFired.length === 0 && R.normalizeStats({ weaponsFired: 'x' }).weaponsFired.length === 0, 'normalizeStats copes with old / bad data');

// ---- match end
const me = (o) => ({ kind: 'solo', modeId: 'solo', won: true, isDraw: false, forfeited: false, difficulty: 'normal', hp: 50, maxHp: 100, ...o });
ok(R.matchEnd(me()).join() === 'first_win', 'fires first_win, nothing else on a plain win');
ok(!R.matchEnd(me({ won: false })).length && !R.matchEnd(me({ isDraw: true })).length && !R.matchEnd(me({ forfeited: true })).length, 'quiet: loss / draw / forfeit');
ok(!R.matchEnd(me({ kind: 'passplay' })).length && !R.matchEnd(me({ kind: 'tutorial' })).length, 'quiet: pass & play / tutorial win');
ok(R.matchEnd(me({ difficulty: 'hard' })).includes('win_hard') && !R.matchEnd(me({ difficulty: 'normal' })).includes('win_hard') && !R.matchEnd(me({ difficulty: 'hard', kind: 'campaign' })).includes('win_hard'), 'win_hard: Solo + Hard only');
ok(R.matchEnd(me({ modeId: 'ffa' })).includes('ffa_win') && !R.matchEnd(me()).includes('ffa_win'), 'ffa_win: FFA only');
ok(R.matchEnd(me({ kind: 'online' })).includes('online_win') && !R.matchEnd(me()).includes('online_win'), 'online_win: online only');
ok(R.matchEnd(me({ hp: 100 })).includes('flawless') && !R.matchEnd(me({ hp: 99 })).includes('flawless') && !R.matchEnd(me({ hp: 0, maxHp: 0 })).includes('flawless'), 'flawless: full hull only');
ok(R.tutorialDone().join() === 'tutorial', 'tutorial fires');

// ---- profile-based
ok(!R.progress(undefined).length && !R.progress({ upgrades: { armor: 1, cannon: 1, engine: 1, systems: 1 } }).length, 'quiet: fresh / old save');
ok(R.progress({ upgrades: { armor: 2 } }).join() === 'first_upgrade', 'fires first_upgrade');
const u5 = { armor: 5, cannon: 5, engine: 5, systems: 5 };
ok(R.progress({ upgrades: u5 }).includes('full_armory') && !R.progress({ upgrades: { ...u5, engine: 4 } }).includes('full_armory'), 'full_armory: all four at 5 only');
ok(R.progress({ campaignStars: { op_1: 3 } }).includes('three_star') && !R.progress({ campaignStars: { op_1: 2 } }).includes('three_star'), 'three_star: a 3-star op only');
const allOps = Object.fromEntries(R.CAMPAIGN_OPS.map((id) => [id, 1]));
ok(R.progress({ campaignStars: allOps }).includes('crater_king') && !R.progress({ campaignStars: { ...allOps, op_6: 0 } }).includes('crater_king'), 'crater_king: all six ops only');
ok(JSON.stringify(R.CAMPAIGN_OPS) === JSON.stringify(CAMPAIGN_MISSIONS.map((m) => m.id)) && CAMPAIGN_MISSIONS.length === 6, 'six campaign ops (description says six) and ids match');
ok(R.progress({ wins: 25 }).includes('wins_25') && !R.progress({ wins: 24 }).includes('wins_25'), 'wins_25 at 25, quiet at 24');

// every slug is covered by at least one driven fire (above) - prove from this file's own text
const self = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
for (const s of slugs) ok(new RegExp("(fires|'fires|\\.includes\\(|join\\(\\) === )[^\\n]*" + s).test(self) || self.includes("'" + s + "'") , 'test drives ' + s);

// ---- main.js wiring (call sites)
ok(mainSrc.includes('createAchievements({ game: "crater-kings", defs: ACH_DEFS })'), 'main.js creates the achievements helper');
ok(/async playVolleyReport\(report\) \{\s*this\._achVolley\(report\)/.test(mainSrc), 'call site: every volley (local + online) -> volley rules');
ok(mainSrc.includes('this._achMatchEnd(report.matchResult, report);') && (mainSrc.match(/_achMatchEnd\(report\.matchResult, report\)/g) || []).length === 2, 'call site: local and online match end');
ok(mainSrc.includes('ACH.tutorialDone()'), 'call site: tutorial');
ok(mainSrc.includes('ACH.crateDriven(picked, this.sessionKind)'), 'call site: driven crate pickup');
ok(/buyUpgradeTrack\(trackId\);\s*if \(res\.ok\) \{\s*this\._achProgress\(\)/.test(mainSrc), 'call site: upgrade purchase');
ok(/this\._achProgress\(\);\s*\n\s*this\.netClient = null/.test(mainSrc), 'call site: progress credited at load');
ok(mainSrc.includes('crater_kings_ach_v1') && mainSrc.includes('crater_kings_commander_v1') === false, 'new save key used; commander key not touched in main.js');
const prog = fs.readFileSync(path.join(root, 'runtime', 'sim', 'progression.js'), 'utf8');
ok(prog.includes('"crater_kings_commander_v1"'), 'commander save key unchanged');
const shared = path.join(root, '..', 'checkers', 'runtime', '3d', 'ffg_achievements.js');
if (fs.existsSync(shared)) ok(fs.readFileSync(shared).equals(fs.readFileSync(path.join(root, 'runtime', 'ui', 'ffg_achievements.js'))), 'ffg_achievements.js is byte-identical to the shared copy');

// ---- shared helper: idempotent, local-only when signed out, posts to the portal when signed in
{
  const posts = []; const store = {}; const listeners = [];
  globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
  globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, querySelector: () => ({}) }), body: { appendChild() {} } };
  globalThis.requestAnimationFrame = (f) => f();
  const parent = { postMessage: (m) => posts.push(m) };
  globalThis.window = { parent, addEventListener: (t, f) => listeners.push(f), removeEventListener() {} };
  const { createAchievements } = await import('../ui/ffg_achievements.js');
  const ach = createAchievements({ game: 'crater-kings', defs: ACH_DEFS });
  ok(ach.unlock('first_shot') === true && ach.unlock('first_shot') === false, 'helper: unlock is idempotent');
  ok(ach.has('first_shot') && ach.count === 1, 'helper: remembered locally while signed out');
  ok(posts.filter((m) => m.type === 'forgeflow:achievement').length === 1, 'helper: posts forgeflow:achievement once');
  ok(ach.unlock('not_a_slug') === false, 'helper: unknown slug ignored');
  posts.length = 0; for (const f of listeners) f({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(posts.some((m) => m.type === 'forgeflow:achievement' && m.achievementSlug === 'first_shot'), 'helper: guest unlocks re-sent when the player signs in');
  ach.dispose();
}

console.log(fail ? fail + ' FAILED, ' + pass + ' passed' : 'CRATER KINGS ACHIEVEMENTS ALL PASSED (' + pass + ' checks, ' + json.length + ' achievements)');
process.exit(fail ? 1 : 0);
