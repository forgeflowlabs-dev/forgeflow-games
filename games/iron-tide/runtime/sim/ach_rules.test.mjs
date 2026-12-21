// Iron Tide achievements.   node runtime/sim/ach_rules.test.mjs   (from games/iron-tide)
// achievements.json == ACH_DEFS; every slug is DRIVEN (fires on the right play, quiet on the wrong one) through the real tracker;
// a real Battleship sim game is replayed through it; the real shared ffg_achievements.js is driven (portal post, idempotent, guest -> sign-in);
// and the renderer's call sites are checked statically.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as R from './ach_rules.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const require = createRequire(import.meta.url);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const has = (l, s) => l.includes(s);
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };

// ---- json == defs
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
ok(JSON.stringify(json) === JSON.stringify(R.ACH_DEFS.map((d) => ({ slug: d.slug, name: d.name, description: d.description, tier: d.tier, points: POINTS[d.tier], secret: !!d.secret }))), 'achievements.json equals ACH_DEFS (+points, secret)');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length && json.length >= 16 && json.length <= 26, 'slugs unique, 16..26 rows (' + json.length + ')');
const tiers = {}; for (const a of json) tiers[a.tier] = (tiers[a.tier] || 0) + 1;
ok(tiers.bronze && tiers.silver && tiers.gold && tiers.diamond >= 1 && tiers.diamond <= 3, 'tier mix ' + JSON.stringify(tiers));
const nSecret = json.filter((a) => a.secret).length; ok(nSecret >= 2 && nSecret <= 3, 'secret count ' + nSecret);
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points && (a.secret === true || a.secret === false), 'points/secret ' + a.slug);
  ok(a.name && a.name.length <= 40 && a.description && a.description.length <= 240 && /[.]$/.test(a.description), 'text ' + a.slug);
  ok(!/\b(bots?|ai|a\.i\.|cpu|computer|robots?|npcs?)\b/i.test(a.name + ' ' + a.description), 'no bot/AI/CPU wording ' + a.slug);
}

// ---- drive helpers: a store like the achievements module's counters
const mkStore = () => { const c = {}; return { get: (k) => c[k] || 0, bump: (k, n) => (c[k] = (c[k] || 0) + (n == null ? 1 : n)), c }; };
const seen = new Set();
const note = (l) => { for (const s of l) { ok(slugs.includes(s), 'tracker only returns published slugs: ' + s); seen.add(s); } return l; };
const T = (store) => R.createTracker(store || mkStore());
// run a list of [method, ...args] and return everything it earned (in order)
function run(t, steps) { const out = []; for (const [m, ...a] of steps) out.push(...note(t[m](...a))); return out; }
const hit = (id) => ['playerShot', 'hit', id || 'carrier'], miss = ['playerShot', 'miss', null], sink = (id) => ['playerShot', 'sink', id];
const solo = (extra) => ['begin', Object.assign({ handPlaced: false, online: false }, extra)];
const END = (o) => ['end', Object.assign({ online: false, victory: true, difficulty: 'normal', turns: 60, fleetSize: 5, enemyFleetSize: 5 }, o)];

// first_hit / cold_open / hit_streak_3 / first_sink
ok(!has(run(T(), [solo(), miss]), 'first_hit'), 'quiet: first_hit on a miss');
ok(has(run(T(), [solo(), miss, hit()]), 'first_hit'), 'fires: first_hit');
ok(has(run(T(), [solo(), hit()]), 'cold_open'), 'fires: cold_open (first shot hits)');
ok(!has(run(T(), [solo(), miss, hit()]), 'cold_open'), 'quiet: cold_open when the first shot missed');
ok(!has(run(T(), [solo(), hit(), hit()]), 'hit_streak_3') && has(run(T(), [solo(), hit(), hit(), hit()]), 'hit_streak_3'), 'hit_streak_3 fires on the 3rd hit in a row, quiet at 2');
ok(!has(run(T(), [solo(), hit(), hit(), miss, hit()]), 'hit_streak_3'), 'quiet: hit_streak_3 after a miss breaks the run');
ok(has(run(T(), [solo(), hit(), hit(), sink('cruiser')]), 'hit_streak_3'), 'a sink continues a hit streak');
ok(!has(run(T(), [solo(), hit()]), 'first_sink') && has(run(T(), [solo(), sink('destroyer')]), 'first_sink'), 'first_sink fires on a sink only');
// hand_placed
ok(has(run(T(), [solo({ handPlaced: true })]), 'hand_placed') && !has(run(T(), [solo({ handPlaced: false })]), 'hand_placed'), 'hand_placed fires only when Auto-place was not used');
// abilities
ok(has(run(T(), [['abilityUsed', 'barrage']]), 'first_ability') && !run(T(), [['abilityUsed', 'bogus']]).length, 'first_ability fires on a real ability, quiet on junk');
{ const st = mkStore(), t = T(st), got = [];
  for (const k of R.ABILITY_KEYS.slice(0, -1)) { got.push(...run(t, [['abilityUsed', k]])); ok(!has(got, 'all_abilities'), 'quiet: all_abilities before the last (' + k + ')'); }
  ok(has(run(t, [['abilityUsed', 'double']]), 'all_abilities'), 'fires: all_abilities on the fifth distinct ability');
  const t2 = T(), g2 = []; for (let i = 0; i < 6; i++) g2.push(...run(t2, [['abilityUsed', 'scan']])); ok(!has(g2, 'all_abilities'), 'quiet: all_abilities with one ability reused'); }
// combo
ok(!R.createTracker(mkStore()).combo(13.9).length && has(note(R.createTracker(mkStore()).combo(14)), 'power_surge'), 'power_surge fires at COMBO 14, quiet at 13.9');
// all_types (Solo only; persists across battles)
{ const st = mkStore(), t = T(st);
  R.SHIP_IDS.slice(0, -1).forEach((id, i) => { const g = run(t, [solo(), sink(id), END({ victory: false })]); ok(!has(g, 'all_types'), 'quiet: all_types before the last type (' + id + ')'); });
  ok(has(run(t, [solo(), sink('destroyer')]), 'all_types'), 'fires: all_types on the fifth type (across battles)');
  const tOn = T(), go = []; for (const id of R.SHIP_IDS) go.push(...run(tOn, [['begin', { online: true }], sink(null)])); ok(!has(go, 'all_types'), 'quiet: online sinks do not count toward all_types'); }
// play_5 / wins_10 / wins_25 / first_win
{ const t = T(), g = []; for (let i = 0; i < 4; i++) g.push(...run(t, [solo(), END({ victory: i % 2 === 0 })])); ok(!has(g, 'play_5'), 'quiet: play_5 after 4 battles'); ok(has(run(t, [solo(), END({ victory: false })]), 'play_5'), 'fires: play_5 on the 5th finished battle (a loss counts)'); }
ok(has(run(T(), [solo(), END({})]), 'first_win') && !has(run(T(), [solo(), END({ victory: false })]), 'first_win'), 'first_win fires on a Solo win only');
{ const t = T(), g = []; for (let i = 0; i < 9; i++) g.push(...run(t, [solo(), END({})])); ok(!has(g, 'wins_10'), 'quiet: wins_10 at 9 wins'); const g10 = run(t, [solo(), END({})]); ok(has(g10, 'wins_10') && !has(g10, 'wins_25'), 'fires: wins_10 at 10');
  for (let i = 0; i < 14; i++) g.push(...run(t, [solo(), END({})])); ok(!has(g, 'wins_25'), 'quiet: wins_25 at 24 wins'); ok(has(run(t, [solo(), END({})]), 'wins_25'), 'fires: wins_25 at 25'); }
// online
ok(has(run(T(), [['begin', { online: true }], ['end', { online: true, victory: true, reason: 'destroyed' }]]), 'play_online'), 'fires: play_online on an online win');
ok(has(run(T(), [['begin', { online: true }], ['end', { online: true, victory: false, reason: 'destroyed' }]]), 'play_online'), 'fires: play_online on an online loss');
ok(has(run(T(), [['begin', { online: true }], ['end', { online: true, victory: true, reason: 'destroyed' }]]), 'online_win'), 'fires: online_win when the other fleet is destroyed');
ok(!has(run(T(), [['begin', { online: true }], ['end', { online: true, victory: true, reason: 'left' }]]), 'online_win'), 'quiet: online_win when the other captain just left');
ok(!has(run(T(), [['begin', { online: true }], ['end', { online: true, victory: false, reason: 'destroyed' }]]), 'online_win'), 'quiet: online_win on a loss');
ok(!has(run(T(), [['begin', { online: true }], ['end', { online: true, victory: true, reason: 'destroyed' }]]), 'first_win'), 'quiet: an online win is not a Solo win');
// difficulty
for (const [d, exp] of [['easy', []], ['normal', ['win_normal']], ['hard', ['win_normal', 'win_hard']]]) {
  const g = run(T(), [solo(), END({ difficulty: d })]);
  ok(has(g, 'win_normal') === exp.includes('win_normal') && has(g, 'win_hard') === exp.includes('win_hard'), 'difficulty ' + d + ' -> win_normal/win_hard as expected');
}
ok(!has(run(T(), [solo(), END({ difficulty: 'hard', victory: false })]), 'win_hard'), 'quiet: win_hard on a loss');
{ const t = T(), a = run(t, [solo(), END({ difficulty: 'easy' })]), b = run(t, [solo(), END({ difficulty: 'normal' })]); ok(!has(a.concat(b), 'all_difficulties'), 'quiet: all_difficulties after easy + normal'); ok(has(run(t, [solo(), END({ difficulty: 'hard' })]), 'all_difficulties'), 'fires: all_difficulties once all three are won'); 
  const t2 = T(); for (let i = 0; i < 3; i++) run(t2, [solo(), END({ difficulty: 'hard' })]); ok(!has(run(t2, [solo(), END({ difficulty: 'hard' })]), 'all_difficulties'), 'quiet: all_difficulties with hard wins only'); }
// quick_win
ok(has(run(T(), [solo(), END({ turns: 40 })]), 'quick_win') && !has(run(T(), [solo(), END({ turns: 41 })]), 'quick_win'), 'quick_win fires at 40 turns, quiet at 41');
ok(!has(run(T(), [solo(), END({ turns: 20, victory: false })]), 'quick_win'), 'quiet: quick_win on a loss');
// sharpshooter: 17 hits / 37 shots = 45.9% fires; 17 / 38 = 44.7% quiet
const shots = (n, h) => { const a = [solo()]; for (let i = 0; i < n; i++) a.push(i < h ? hit() : miss); return a; };
ok(has(run(T(), shots(37, 17).concat([END({})])), 'sharpshooter'), 'fires: sharpshooter at 17 hits / 37 shots');
ok(!has(run(T(), shots(38, 17).concat([END({})])), 'sharpshooter'), 'quiet: sharpshooter at 17 / 38');
ok(!has(run(T(), shots(20, 17).concat([END({ victory: false })])), 'sharpshooter'), 'quiet: sharpshooter on a loss');
ok(!has(run(T(), [solo(), END({})]), 'sharpshooter'), 'quiet: sharpshooter with no shots recorded');
// flawless / hard_flawless / last_ship
const lose = (n) => Array.from({ length: n }, () => ['enemyShot', 'sink']);
ok(has(run(T(), [solo(), ['enemyShot', 'hit'], ['enemyShot', 'miss'], END({})]), 'flawless'), 'fires: flawless when no ship of yours sank (hits do not count)');
ok(!has(run(T(), [solo()].concat(lose(1), [END({})])), 'flawless'), 'quiet: flawless after losing a ship');
ok(has(run(T(), [solo(), END({ difficulty: 'hard' })]), 'hard_flawless') && !has(run(T(), [solo(), END({ difficulty: 'normal' })]), 'hard_flawless') && !has(run(T(), [solo()].concat(lose(1), [END({ difficulty: 'hard' })])), 'hard_flawless'), 'hard_flawless: Hard + no ship lost only');
ok(has(run(T(), [solo()].concat(lose(4), [END({})])), 'last_ship') && !has(run(T(), [solo()].concat(lose(3), [END({})])), 'last_ship') && !has(run(T(), [solo()].concat(lose(5), [END({ victory: false })])), 'last_ship'), 'last_ship: exactly 4 of 5 ships lost and still won');
// close_call
ok(has(run(T(), [solo(), sink('carrier'), sink('battleship'), sink('cruiser'), sink('submarine'), END({ victory: false })]), 'close_call'), 'fires: close_call (lost with 4 of 5 enemy ships sunk)');
ok(!has(run(T(), [solo(), sink('carrier'), sink('battleship'), sink('cruiser'), END({ victory: false })]), 'close_call'), 'quiet: close_call with 3 sunk');
ok(!has(run(T(), [solo(), sink('carrier'), sink('battleship'), sink('cruiser'), sink('submarine'), END({ victory: true })]), 'close_call'), 'quiet: close_call on a win');
// end is idempotent per battle (showEnd can be called more than once)
{ const st = mkStore(), t = T(st); run(t, [solo(), END({})]); ok(!t.end({ victory: true, difficulty: 'normal', turns: 5, fleetSize: 5, enemyFleetSize: 5 }).length && st.get('solo_wins') === 1, 'a second end() for the same battle earns and counts nothing'); }

// ---- a REAL Battleship sim game, replayed through the tracker like the renderer does
require('./battleship.js');   // the package is type:module, so this registers globalThis.FFG.sim.Battleship
const Battleship = globalThis.FFG.sim.Battleship;
{
  const sim = new Battleship({ size: 10, seed: 777, difficulty: 'normal' });
  const st = mkStore(), t = T(st), got = [];
  got.push(...note(t.begin({ handPlaced: true, online: false })));
  const cells = []; sim.enemy.ships.forEach((s) => s.cells.forEach((c) => cells.push(c)));
  let ownSunk = 0;
  for (const c of cells) {
    if (sim.ended) break;
    const resp = sim.playerFire(c.x, c.y);
    got.push(...note(t.playerShot(resp.player.result, resp.player.ship)));
    if (resp.ai) { if (resp.ai.result === 'sink') ownSunk++; got.push(...note(t.enemyShot(resp.ai.result))); }
  }
  ok(sim.ended && sim.winner === 'player', 'real sim: the scripted player wins');
  got.push(...note(t.end({ victory: true, difficulty: sim.difficulty, turns: sim.turnNumber, fleetSize: sim.player.ships.length, enemyFleetSize: sim.enemy.ships.length })));
  for (const s of ['hand_placed', 'first_hit', 'cold_open', 'hit_streak_3', 'first_sink', 'first_win', 'win_normal', 'quick_win', 'sharpshooter', 'all_types']) ok(has(got, s), 'real sim game earned ' + s);
  ok(sim.turnNumber <= 40, 'real sim: 17 shots finish in <= 40 turns (' + sim.turnNumber + ')');
  ok(has(got, 'flawless') === (ownSunk === 0) && has(got, 'last_ship') === (ownSunk === 4), 'real sim: flawless/last_ship agree with the sim (' + ownSunk + ' ships lost)');
}

// ---- every published slug was driven above
const missing = slugs.filter((s) => !seen.has(s));
ok(missing.length === 0, 'every published slug fired in a driven run' + (missing.length ? ' -> never fired: ' + missing.join() : ''));
ok(JSON.stringify(R.ALL.slice().sort()) === JSON.stringify(slugs.slice().sort()), 'rules ALL == published slugs');

// ---- the real shared achievements module: portal post, guest -> signed-in, idempotent
{
  const posts = [], listeners = [], ls = {};
  const el = () => ({ style: {}, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, set innerHTML(v) {}, isConnected: true });
  globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } };
  globalThis.document = { createElement: el, getElementById: () => null, body: el() };
  globalThis.requestAnimationFrame = (f) => f();
  globalThis.window = { addEventListener: (t, f) => listeners.push(f), removeEventListener() {}, parent: { postMessage: (m) => posts.push(m) } };
  const { createAchievements } = await import(pathToFileURL(path.join(root, 'runtime', '3d', 'ffg_achievements.js')).href);
  const a = createAchievements({ game: 'iron-tide', defs: R.ACH_DEFS });
  ok(posts.some((m) => m.type === 'forgeflow:whoami'), 'module asks the portal who is signed in');
  const tr = R.createTracker({ get: (k) => a.get(k), bump: (k, n) => a.bump(k, n) });
  for (const s of tr.playerShot('hit', 'carrier')) a.unlock(s);
  const sent = () => posts.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
  ok(has(sent(), 'first_hit') && has(sent(), 'cold_open'), 'guest unlock posts the slugs (first_hit, cold_open) to the portal');
  const n0 = sent().length; a.unlock('first_hit'); ok(sent().length === n0, 'idempotent: unlocking again posts nothing');
  ok(a.unlock('not_a_slug') === false, 'unknown slug ignored');
  ok(JSON.parse(ls.ffg_ach_iron_tide || 'null') === null && JSON.parse(ls['ffg_ach_iron-tide']).earned.first_hit > 0, 'earned slugs are kept on this device under the new key ffg_ach_iron-tide');
  listeners.forEach((f) => f({ data: { type: 'forgeflow:identity', signedIn: true } }));
  ok(sent().filter((s) => s === 'first_hit').length === 2, 'on sign-in everything earned as a guest is re-sent');
}

// ---- the renderer's call sites (static)
const src = fs.readFileSync(path.join(root, 'runtime', '3d', 'ffg_battleship_3d.js'), 'utf8');
for (const [name, re] of [
  ['begin (startBattle)', /function startBattle\(\) \{\s*achT\(\(t\) => t\.begin\(\{ handPlaced: !achAutoUsed, online: netMode \}\)\)/],
  ['begin (direct)', /achT\(\(t\) => t\.begin\(\{ handPlaced: false, online: netMode \}\)\)/],
  ['Auto-place flag', /async function autoPlace\(\) \{\s*achAutoUsed = true;/],
  ['playerShot (Solo)', /side === "player"\) \{ if \(!netMode\) achT\(\(t\) => t\.playerShot\(r\.result, r\.ship\)\)/],
  ['playerShot (online)', /achT\(\(t\) => t\.playerShot\(outcome, null\)\)/],
  ['enemyShot', /achT\(\(t\) => t\.enemyShot\(r\.result\)\)/],
  ['combo', /achT\(\(t\) => t\.combo\(comboPower\)\)/],
  ['abilityUsed x2', /achT\(\(t\) => t\.abilityUsed\(k\)\)[\s\S]*achT\(\(t\) => t\.abilityUsed\(k\)\)/],
  ['end (Solo)', /function showEnd\(victory\) \{\s*if \(!netMode\) achT\(\(t\) => t\.end\(\{ online: false/],
  ['end (online)', /achT\(\(t\) => t\.end\(\{ online: true, victory: !!victory, reason: subtitle === "Enemy fleet destroyed"/],
  ['game id', /_createAch\(\{ game: "iron-tide", defs: _AchRules\.ACH_DEFS \}\)/],
]) ok(re.test(src), 'call site present: ' + name);
ok(fs.readFileSync(path.join(root, 'runtime', '3d', 'ffg_achievements.js')).equals(fs.readFileSync(path.join(root, '..', 'checkers', 'runtime', '3d', 'ffg_achievements.js'))), 'ffg_achievements.js is byte-identical to the checkers copy');
ok(fs.readFileSync(path.join(root, 'runtime', '3d', 'ffg_achievements.js'), 'utf8').includes('forgeflow:achievement'), 'portal message type is forgeflow:achievement');

console.log((fail ? 'FAILED ' + fail + ' of ' : 'IRON TIDE ACHIEVEMENTS ALL PASSED (') + (pass + fail) + ' checks, ' + json.length + ' achievements' + (fail ? '' : ')'));
process.exit(fail ? 1 : 0);
