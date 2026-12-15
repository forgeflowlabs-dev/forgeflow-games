// Tide Breakers achievements.   node runtime/sim/ach_rules.test.mjs   (from games/tide-breakers)
// achievements.json == ACH_DEFS; every slug is DRIVEN (fires on the right play, quiet on the wrong one) through the real tracker;
// a real NavalFree sim battle is replayed through it; the real shared ffg_achievements.js is driven (portal post, idempotent, guest -> sign-in);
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
function run(t, steps) { const out = []; for (const [m, ...a] of steps) out.push(...note(t[m](...a))); return out; }
const begin = (o) => ['begin', Object.assign({ online: false, difficulty: 'normal' }, o)];
const F = (o) => ['fire', Object.assign({ result: 'hit', crit: false, friendlyFire: false, redirected: false, range: 40, gunRange: 100, victimId: 'E-cruiser', turn: 1, reaction: false }, o)];
const END = (o) => ['end', Object.assign({ online: false, victory: true, reason: 'destroyed', turns: 14, ownLost: 2, fleetSize: 5, enemyLost: 5, enemyFleetSize: 5 }, o)];

// first_hit / first_sink
ok(!has(run(T(), [begin(), F({ result: 'miss' })]), 'first_hit') && has(run(T(), [begin(), F({})]), 'first_hit'), 'first_hit fires on a hit, quiet on a miss');
ok(!has(run(T(), [begin(), F({ result: 'invalid' })]), 'first_hit'), 'quiet: first_hit on an invalid shot');
ok(!has(run(T(), [begin(), F({ friendlyFire: true })]), 'first_hit'), 'quiet: first_hit when the hull you hit was your own');
ok(!has(run(T(), [begin(), F({})]), 'first_sink') && has(run(T(), [begin(), F({ result: 'sink', sunk: true })]), 'first_sink'), 'first_sink fires on a sink only');
ok(!has(run(T(), [begin(), F({ result: 'sink', friendlyFire: true })]), 'first_sink'), 'quiet: first_sink when you sank your own ship');
// own_goal
ok(has(run(T(), [begin(), F({ friendlyFire: true, victimId: 'P-cruiser' })]), 'own_goal') && !has(run(T(), [begin(), F({ friendlyFire: true, result: 'miss' })]), 'own_goal') && !has(run(T(), [begin(), F({})]), 'own_goal'), 'own_goal fires on a friendly hit; quiet on a friendly miss and on an enemy hit');
// crit
ok(has(run(T(), [begin(), F({ crit: true })]), 'crit') && !has(run(T(), [begin(), F({})]), 'crit') && !has(run(T(), [begin(), F({ crit: true, result: 'miss' })]), 'crit'), 'crit fires on a critical HIT only');
// overwatch_hit
ok(has(run(T(), [begin(), F({ reaction: true })]), 'overwatch_hit') && !has(run(T(), [begin(), F({ reaction: true, result: 'miss' })]), 'overwatch_hit') && !has(run(T(), [begin(), F({})]), 'overwatch_hit'), 'overwatch_hit fires on a reaction-shot hit only');
// long_shot: 90% of gun range
ok(has(run(T(), [begin(), F({ range: 90, gunRange: 100 })]), 'long_shot') && !has(run(T(), [begin(), F({ range: 89.9, gunRange: 100 })]), 'long_shot'), 'long_shot fires at 90% of gun range, quiet just under');
ok(!has(run(T(), [begin(), F({ range: 100, gunRange: 100, redirected: true })]), 'long_shot') && !has(run(T(), [begin(), F({ range: 100, gunRange: 100, result: 'miss' })]), 'long_shot'), 'quiet: long_shot on a redirected shell or a miss');
// double_sink: same turn, normal shots only
ok(!has(run(T(), [begin(), F({ result: 'sink', turn: 3 })]), 'double_sink') && has(run(T(), [begin(), F({ result: 'sink', turn: 3 }), F({ result: 'sink', turn: 3 })]), 'double_sink'), 'double_sink fires on the 2nd sink in one turn');
ok(!has(run(T(), [begin(), F({ result: 'sink', turn: 3 }), F({ result: 'sink', turn: 4 })]), 'double_sink'), 'quiet: double_sink across two different turns');
ok(!has(run(T(), [begin(), F({ result: 'sink', turn: 3 }), F({ result: 'sink', turn: 3, reaction: true })]), 'double_sink'), 'quiet: double_sink when one sink was an overwatch reaction');
// swipe / stances / shield
ok(has(run(T(), [['swipe']]), 'first_swipe'), 'first_swipe fires on a swiped drive');
ok(has(run(T(), [['stance', 'defend']]), 'first_defend') && !run(T(), [['stance', 'overwatch']]).length, 'first_defend fires on DEFEND, quiet on OVERWATCH');
ok(has(run(T(), [begin(), ['shieldHit']]), 'hold_fast'), 'hold_fast fires when a shielded ship is hit');
// all_classes (Solo only; persists across battles)
{ const st = mkStore(), t = T(st);
  R.CLASSES.slice(0, -1).forEach((c) => { const g = run(t, [begin(), F({ result: 'sink', victimId: 'E-' + c }), END({ victory: false })]); ok(!has(g, 'all_classes'), 'quiet: all_classes before the last class (' + c + ')'); });
  ok(has(run(t, [begin(), F({ result: 'sink', victimId: 'E-gunboat' })]), 'all_classes'), 'fires: all_classes on the fifth class (across battles)');
  const tOn = T(), go = []; for (const c of R.CLASSES) go.push(...run(tOn, [begin({ online: true }), F({ result: 'sink', victimId: 'E-' + c })])); ok(!has(go, 'all_classes'), 'quiet: online sinks do not count toward all_classes'); }
// play_5 / first_win / wins
{ const t = T(), g = []; for (let i = 0; i < 4; i++) g.push(...run(t, [begin(), END({ victory: i % 2 === 0 })])); ok(!has(g, 'play_5'), 'quiet: play_5 after 4 battles'); ok(has(run(t, [begin(), END({ victory: false })]), 'play_5'), 'fires: play_5 on the 5th finished battle (a loss counts)'); }
ok(has(run(T(), [begin(), END({})]), 'first_win') && !has(run(T(), [begin(), END({ victory: false })]), 'first_win'), 'first_win fires on a Solo win only');
{ const t = T(), g = []; for (let i = 0; i < 9; i++) g.push(...run(t, [begin(), END({})])); ok(!has(g, 'wins_10'), 'quiet: wins_10 at 9 wins'); const g10 = run(t, [begin(), END({})]); ok(has(g10, 'wins_10') && !has(g10, 'wins_25'), 'fires: wins_10 at 10');
  for (let i = 0; i < 14; i++) g.push(...run(t, [begin(), END({})])); ok(!has(g, 'wins_25'), 'quiet: wins_25 at 24 wins'); ok(has(run(t, [begin(), END({})]), 'wins_25'), 'fires: wins_25 at 25'); }
// online
const onl = (o) => [begin({ online: true }), END(Object.assign({ online: true }, o))];
ok(has(run(T(), onl({ victory: true })), 'play_online') && has(run(T(), onl({ victory: false })), 'play_online'), 'play_online fires on an online win and loss');
ok(has(run(T(), onl({ victory: true })), 'online_win') && !has(run(T(), onl({ victory: true, reason: 'left' })), 'online_win') && !has(run(T(), onl({ victory: false })), 'online_win'), 'online_win: fleet destroyed only (not a leaver, not a loss)');
ok(!has(run(T(), onl({ victory: true })), 'first_win'), 'quiet: an online win is not a Solo win');
// difficulty
for (const [d, exp] of [['easy', []], ['normal', ['win_normal']], ['hard', ['win_normal', 'win_hard']]]) {
  const g = run(T(), [begin({ difficulty: d }), END({})]);
  ok(has(g, 'win_normal') === exp.includes('win_normal') && has(g, 'win_hard') === exp.includes('win_hard'), 'difficulty ' + d + ' -> win_normal/win_hard as expected');
}
ok(!has(run(T(), [begin({ difficulty: 'hard' }), END({ victory: false })]), 'win_hard'), 'quiet: win_hard on a loss');
{ const t = T(), a = run(t, [begin({ difficulty: 'easy' }), END({})]), b = run(t, [begin({ difficulty: 'normal' }), END({})]); ok(!has(a.concat(b), 'all_difficulties'), 'quiet: all_difficulties after easy + normal'); ok(has(run(t, [begin({ difficulty: 'hard' }), END({})]), 'all_difficulties'), 'fires: all_difficulties once all three are won');
  const t2 = T(); for (let i = 0; i < 3; i++) run(t2, [begin({ difficulty: 'hard' }), END({})]); ok(!has(run(t2, [begin({ difficulty: 'hard' }), END({})]), 'all_difficulties'), 'quiet: all_difficulties with hard wins only'); }
// quick_win: <= 10 turns on Normal/Hard
ok(has(run(T(), [begin(), END({ turns: 10 })]), 'quick_win') && !has(run(T(), [begin(), END({ turns: 11 })]), 'quick_win'), 'quick_win fires at 10 turns, quiet at 11');
ok(!has(run(T(), [begin({ difficulty: 'easy' }), END({ turns: 5 })]), 'quick_win') && !has(run(T(), [begin(), END({ turns: 5, victory: false })]), 'quick_win'), 'quiet: quick_win on Easy or on a loss');
// no_stance
ok(has(run(T(), [begin(), END({})]), 'no_stance') && !has(run(T(), [begin(), ['stance', 'defend'], END({})]), 'no_stance') && !has(run(T(), [begin(), ['stance', 'overwatch'], END({})]), 'no_stance'), 'no_stance fires only if neither stance was used');
ok(!has(run(T(), [begin({ difficulty: 'easy' }), END({})]), 'no_stance') && !has(run(T(), [begin(), END({ victory: false })]), 'no_stance'), 'quiet: no_stance on Easy or on a loss');
{ const t = T(); run(t, [begin(), ['stance', 'defend'], END({})]); ok(has(run(t, [begin(), END({})]), 'no_stance'), 'no_stance: a stance used in an earlier battle does not carry over'); }
// flawless / hard_flawless / last_ship
ok(has(run(T(), [begin(), END({ ownLost: 0 })]), 'flawless') && !has(run(T(), [begin(), END({ ownLost: 1 })]), 'flawless'), 'flawless fires with 0 ships lost, quiet with 1');
ok(has(run(T(), [begin({ difficulty: 'hard' }), END({ ownLost: 0 })]), 'hard_flawless') && !has(run(T(), [begin(), END({ ownLost: 0 })]), 'hard_flawless') && !has(run(T(), [begin({ difficulty: 'hard' }), END({ ownLost: 1 })]), 'hard_flawless'), 'hard_flawless: Hard + no ship lost only');
ok(has(run(T(), [begin(), END({ ownLost: 4 })]), 'last_ship') && !has(run(T(), [begin(), END({ ownLost: 3 })]), 'last_ship') && !has(run(T(), [begin(), END({ ownLost: 5, victory: false })]), 'last_ship'), 'last_ship: exactly 4 of 5 ships lost and still won');
// close_call
ok(has(run(T(), [begin(), END({ victory: false, enemyLost: 4 })]), 'close_call') && !has(run(T(), [begin(), END({ victory: false, enemyLost: 3 })]), 'close_call') && !has(run(T(), [begin(), END({ victory: true, enemyLost: 5 })]), 'close_call'), 'close_call: lose with exactly 4 of 5 enemy ships sunk');
// end idempotent
{ const st = mkStore(), t = T(st); run(t, [begin(), END({})]); ok(!t.end({ online: false, victory: true, turns: 5, ownLost: 0, fleetSize: 5, enemyLost: 5, enemyFleetSize: 5 }).length && st.get('solo_wins') === 1, 'a second end() for the same battle earns and counts nothing'); }

// ---- REAL NavalFree sim battles, played through the tracker the way the renderer reports them
require('./navalfree.js');   // package is type:module -> registers globalThis.FFG.sim.NavalFree
const N = globalThis.FFG.sim.NavalFree;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
let realFirst = 0, realSink = 0, realEnd = 0, realClass = 0;
for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
  const sim = new N({ width: 380, height: 300, seed, firstSide: 'player', actionsPerTurn: 2, aiSkill: 'normal', ships: N.defaultFleet(380, 300) });
  const st = mkStore(), t = T(st), got = [];
  got.push(...note(t.begin({ online: false, difficulty: 'normal' })));
  let guard = 0;
  while (!sim.ended && guard++ < 120) {
    // the player: each ship shoots anything it can see, otherwise steams toward the nearest enemy
    for (const s of sim.shipsOf('player')) {
      for (let a = 0; a < 2 && !sim.ended && s.actionsLeft > 0 && !s.sunk; a++) {
        const foes = sim.shipsOf('enemy').sort((x, y) => dist(s, x) - dist(s, y));
        const tgt = foes.find((e) => sim.canFireAt(s.id, e.x, e.y, e.id).ok);
        if (tgt) { const r = sim.fireAt(s.id, tgt.id); got.push(...note(t.fire({ result: r.result, crit: !!r.crit, friendlyFire: !!r.friendlyFire, redirected: !!r.redirected, range: r.range, gunRange: s.gun.range, victimId: r.target, turn: sim.turnNumber, reaction: false }))); }
        else if (foes[0]) sim.moveShip(s.id, { x: foes[0].x, y: foes[0].y });
      }
    }
    if (sim.ended) break;
    sim.endTurn(); sim.aiPlanSide('enemy'); if (!sim.ended) sim.endTurn();
  }
  const own = sim.ships.filter((x) => x.side === 'player'), foe = sim.ships.filter((x) => x.side === 'enemy');
  const ownLost = own.filter((x) => x.sunk).length;
  got.push(...note(t.end({ online: false, victory: sim.winner === 'player', reason: 'destroyed', turns: sim.turnNumber, ownLost, fleetSize: own.length, enemyLost: foe.filter((x) => x.sunk).length, enemyFleetSize: foe.length })));
  if (sim.ended) realEnd++;
  if (has(got, 'first_hit')) realFirst++;
  if (has(got, 'first_sink')) realSink++;
  ok(has(got, 'first_win') === (sim.winner === 'player'), 'real sim seed ' + seed + ': first_win agrees with the winner');
  ok(has(got, 'flawless') === (sim.winner === 'player' && ownLost === 0), 'real sim seed ' + seed + ': flawless agrees with ships lost (' + ownLost + ')');
  ok(has(got, 'play_5') === false && has(got, 'close_call') === (sim.winner !== 'player' && foe.filter((x) => x.sunk).length === 4), 'real sim seed ' + seed + ': close_call agrees with the sim');
  realClass += R.CLASSES.filter((c) => st.get('sunk_' + c) > 0).length;
}
ok(realEnd === 8, 'real sim: all 8 battles reached an end (' + realEnd + ')');
ok(realFirst === 8 && realSink >= 6, 'real sim: first_hit in every battle, first_sink in most (' + realFirst + '/8, ' + realSink + '/8)');
ok(realClass > 0, 'real sim: enemy classes recorded from real sinks (' + realClass + ')');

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
  const a = createAchievements({ game: 'tide-breakers', defs: R.ACH_DEFS });
  ok(posts.some((m) => m.type === 'forgeflow:whoami'), 'module asks the portal who is signed in');
  const tr = R.createTracker({ get: (k) => a.get(k), bump: (k, n) => a.bump(k, n) });
  for (const s of tr.fire({ result: 'hit', crit: false, friendlyFire: false, redirected: false, range: 10, gunRange: 100, victimId: 'E-cruiser', turn: 1 })) a.unlock(s);
  const sent = () => posts.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
  ok(has(sent(), 'first_hit'), 'guest unlock posts the slug (first_hit) to the portal');
  const n0 = sent().length; a.unlock('first_hit'); ok(sent().length === n0, 'idempotent: unlocking again posts nothing');
  ok(a.unlock('not_a_slug') === false, 'unknown slug ignored');
  ok(JSON.parse(ls['ffg_ach_tide-breakers']).earned.first_hit > 0, 'earned slugs are kept on this device under the new key ffg_ach_tide-breakers');
  listeners.forEach((f) => f({ data: { type: 'forgeflow:identity', signedIn: true } }));
  ok(sent().filter((s) => s === 'first_hit').length === 2, 'on sign-in everything earned as a guest is re-sent');
}

// ---- the renderer's call sites (static)
const src = fs.readFileSync(path.join(root, 'runtime', '3d', 'ffg_navalfree3d.js'), 'utf8');
for (const [name, re] of [
  ['begin (beginGame)', /achT\(\(t\) => t\.begin\(\{ online: netMode, difficulty: diff \}\)\)/],
  ['fire (your shot)', /achFire\(shooter, r, false\);\s*busy = false;/],
  ['fire (overwatch reaction)', /sinkVisual\(enemyShip\); \}\s*\}\s*achFire\(d, res, true\);/],
  ['fire (covering fire)', /sinkVisual\(tgt\); \}\s*\}\s*achFire\(d, res, true\);/],
  ['fire helper reports result/crit/range', /t\.fire\(\{ result: r\.result, crit: !!r\.crit, friendlyFire: !!r\.friendlyFire, redirected: !!r\.redirected, range: r\.range/],
  ['swipe', /if \(!r\.ok\) \{ setHUD\(reasonText\(r\.reason\)\); return; \}\s*achT\(\(t\) => t\.swipe\(\)\)/],
  ['stance defend', /s\.defending = true;[^\n]*\n\s*achT\(\(t\) => t\.stance\("defend"\)\)/],
  ['stance overwatch', /s\.overwatch = true;[^\n]*\n\s*achT\(\(t\) => t\.stance\("overwatch"\)\)/],
  ['shieldHit (enemy shell on a shielded ship)', /v\.side === "player" && v\.defending && res\.result === "hit" \? t\.shieldHit\(\)/],
  ['end (finishMatch)', /function finishMatch\(\) \{[\s\S]*?achT\(\(t\) => \{[\s\S]*?t\.end\(\{ online: netMode, victory: win, reason: "destroyed"/],
  ['game id', /_createAch\(\{ game: "tide-breakers", defs: _AchRules\.ACH_DEFS \}\)/],
]) ok(re.test(src), 'call site present: ' + name);
// the online mirror (the opponent's relayed shots) must NOT report to the tracker
const mirror = src.slice(src.indexOf('async function applyOneRemoteAct'), src.indexOf('let _liveApplied'));
ok(mirror.length > 200 && !/achT|achFire/.test(mirror), "the opponent's relayed shots are not counted for you");
ok(fs.readFileSync(path.join(root, 'runtime', '3d', 'ffg_achievements.js')).equals(fs.readFileSync(path.join(root, '..', 'checkers', 'runtime', '3d', 'ffg_achievements.js'))), 'ffg_achievements.js is byte-identical to the checkers copy');
ok(fs.readFileSync(path.join(root, 'runtime', '3d', 'ffg_achievements.js'), 'utf8').includes('forgeflow:achievement'), 'portal message type is forgeflow:achievement');

console.log((fail ? 'FAILED ' + fail + ' of ' : 'TIDE BREAKERS ACHIEVEMENTS ALL PASSED (') + (pass + fail) + ' checks, ' + json.length + ' achievements' + (fail ? '' : ')'));
process.exit(fail ? 1 : 0);
