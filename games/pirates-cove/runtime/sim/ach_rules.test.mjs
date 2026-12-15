// Pirate's Cove achievements: achievements.json == ach_defs.js == the slugs the rules can unlock; every slug FIRES on the right play and stays
// QUIET on the wrong one; and the call sites in the (non-headless) game files are proven statically, function by function.
//   node runtime/sim/ach_rules.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from './ach_rules.js';
import { ACH_DEFS } from './ach_defs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

let posts = [], listeners = [];
class El { constructor() { this.style = {}; this.children = []; this.isConnected = true; } setAttribute() {} appendChild(c) { this.children.push(c); } remove() {} addEventListener() {} querySelector() { return new El(); }
  set innerHTML(v) { this.children = [new El(), new El(), new El()]; } }
function env() {
  posts = []; listeners = [];
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  globalThis.window = { parent: { postMessage: (m) => posts.push(m) }, addEventListener: (t, f) => listeners.push([t, f]), removeEventListener() {} };
  globalThis.document = { createElement: () => new El(), getElementById: () => null, body: new El() };
  globalThis.requestAnimationFrame = (f) => f();
  globalThis.setTimeout = () => 0;
}
env();
const { createAchievements } = await import('../3d/ffg_achievements.js');
const fresh = () => { env(); const ach = createAchievements({ game: 'pirates-cove', defs: ACH_DEFS }); posts.length = 0; return { ach, rules: R.createRules(ach) }; };
const got = () => posts.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
const all = new Set();
const fires = (label, slug, fn) => { const c = fresh(); fn(c.rules, c.ach); const g = got(); ok(g.includes(slug), 'FIRES ' + label + ' -> ' + slug + ' (got ' + JSON.stringify(g) + ')'); g.forEach((x) => all.add(x)); };
const quiet = (label, slug, fn) => { const c = fresh(); fn(c.rules, c.ach); ok(!got().includes(slug), 'QUIET ' + label + ' -> not ' + slug + ' (got ' + JSON.stringify(got()) + ')'); };

// ---- lists agree
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
ok(JSON.stringify(ACH_DEFS) === JSON.stringify(json.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }))), 'ach_defs.js equals achievements.json');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length && slugs.length >= 16 && slugs.length <= 26, 'unique slugs, 16..26 (' + slugs.length + ')');
ok(JSON.stringify(R.ALL.slice().sort()) === JSON.stringify(slugs.slice().sort()), 'rules module covers exactly the published slugs');
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(typeof a.secret === 'boolean' && a.name && a.description && a.name.length <= 80 && a.description.length <= 240, 'fields ' + a.slug);
  ok(!/\b(bots?|ai|a\.i\.|computer|cpu|npcs?)\b/i.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
}
const tiers = {}; json.forEach((a) => { tiers[a.tier] = (tiers[a.tier] || 0) + 1; });
const secrets = json.filter((a) => a.secret).length;
ok(tiers.diamond >= 1 && tiers.diamond <= 3 && secrets >= 2 && secrets <= 3, 'diamond 1-3, secret 2-3: ' + JSON.stringify(tiers) + ' secret ' + secrets);

// ---- play-by-play
const SHIP = { boss: false, level: 2, hostile: true, rammed: false, squall: false, night: false };
fires('any ship sunk', 'first_sink', (r) => r.sunk(SHIP));
fires('10th ship', 'sink_10', (r) => { for (let i = 0; i < 10; i++) r.sunk(SHIP); }); quiet('9 ships', 'sink_10', (r) => { for (let i = 0; i < 9; i++) r.sunk(SHIP); });
fires('50th ship', 'sink_50', (r) => { for (let i = 0; i < 50; i++) r.sunk(SHIP); }); quiet('49 ships', 'sink_50', (r) => { for (let i = 0; i < 49; i++) r.sunk(SHIP); });
quiet('the Dreadmaw is not an ordinary ship', 'sink_10', (r) => { for (let i = 0; i < 12; i++) r.sunk({ ...SHIP, boss: true }); });
fires('ram sink', 'ram_sink', (r) => r.sunk({ ...SHIP, rammed: true })); quiet('cannon sink', 'ram_sink', (r) => r.sunk(SHIP));
fires('sink in a squall', 'squall', (r) => r.sunk({ ...SHIP, squall: true })); quiet('sink in calm', 'squall', (r) => r.sunk(SHIP));
fires('sink a hard ship', 'hard_sink', (r) => r.sunk({ ...SHIP, level: 5 })); fires('sink a level 7', 'hard_sink', (r) => r.sunk({ ...SHIP, level: 7 }));
quiet('level 4 is Medium', 'hard_sink', (r) => r.sunk({ ...SHIP, level: 4 })); quiet('peaceful level 5', 'hard_sink', (r) => r.sunk({ ...SHIP, level: 5, hostile: false }));
quiet('Dreadmaw is no "hard ship"', 'hard_sink', (r) => r.sunk({ ...SHIP, level: 7, boss: true }));
fires('sink the Dreadmaw', 'dreadmaw', (r) => r.sunk({ ...SHIP, boss: true, level: 7 })); quiet('ordinary ship', 'dreadmaw', (r) => r.sunk({ ...SHIP, level: 7 }));
fires('ram the Dreadmaw', 'rammed_boss', (r) => r.sunk({ ...SHIP, boss: true, rammed: true })); quiet('cannon the Dreadmaw', 'rammed_boss', (r) => r.sunk({ ...SHIP, boss: true }));
quiet('ram an ordinary ship', 'rammed_boss', (r) => r.sunk({ ...SHIP, rammed: true }));
fires('go ashore', 'first_landing', (r) => r.landed()); fires('pirate down', 'first_pirate', (r) => r.foe());
fires('chest', 'first_chest', (r) => r.chest()); quiet('landing is not a chest', 'first_chest', (r) => r.landed());
fires('Dread Captain at night', 'captain', (r) => r.landBoss(true)); quiet('Dread Captain by day', 'captain', (r) => r.landBoss(false));
const IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
fires('3 islands', 'isle_3', (r) => { r.plundered(1, IDS); r.plundered(2, IDS); r.plundered(3, IDS); }); quiet('2 islands', 'isle_3', (r) => { r.plundered(1, IDS); r.plundered(2, IDS); });
quiet('same island twice', 'isle_3', (r) => { for (let i = 0; i < 5; i++) r.plundered(1, IDS); });
fires('10 islands', 'isle_10', (r) => { for (const i of IDS.slice(0, 10)) r.plundered(i, IDS); }); quiet('9 islands', 'isle_10', (r) => { for (const i of IDS.slice(0, 9)) r.plundered(i, IDS); });
fires('every island', 'isle_all', (r) => { for (const i of IDS) r.plundered(i, IDS); }); quiet('all but one', 'isle_all', (r) => { for (const i of IDS.slice(1)) r.plundered(i, IDS); });
fires('hull upgrade', 'first_upgrade', (r) => r.bought('hull')); fires('cannon upgrade', 'first_upgrade', (r) => r.bought('cannon')); fires('rigging upgrade', 'first_upgrade', (r) => r.bought('rigging'));
quiet('repair is not an upgrade', 'first_upgrade', (r) => r.bought('repair')); quiet('a map is not an upgrade', 'first_upgrade', (r) => r.bought('map'));
fires('hire crew', 'first_crew', (r) => r.bought('crew')); quiet('upgrade is not crew', 'first_crew', (r) => r.bought('hull'));
fires('dig the hoard', 'map_dug', (r) => r.dug()); quiet('buy the map only', 'map_dug', (r) => r.bought('map'));
fires('draw flintlock', 'flintlock', (r) => r.weapon('flintlock')); quiet('draw cutlass', 'flintlock', (r) => r.weapon('cutlass'));
fires('charged attack', 'charged', (r) => r.charged());
fires('ship sunk', 'sunk', (r) => r.playerSunk()); quiet('ship not sunk', 'sunk', (r) => r.landed());
fires('win the arena', 'arena_win', (r) => r.arenaWin());
for (const [lv, slug] of [[3, 'level_3'], [5, 'level_5'], [8, 'level_8']]) { fires('ship level ' + lv, slug, (r) => r.tick({ level: lv, gold: 0 })); quiet('ship level ' + (lv - 1), slug, (r) => r.tick({ level: lv - 1, gold: 0 })); }
fires('1000 gold', 'gold_1000', (r) => r.tick({ level: 1, gold: 1000 })); quiet('999 gold', 'gold_1000', (r) => r.tick({ level: 1, gold: 999 }));
// counters survive a reload; an unlock is posted once; guests re-send on sign-in
{
  env(); const a1 = createAchievements({ game: 'pirates-cove', defs: ACH_DEFS }); const r1 = R.createRules(a1); for (let i = 0; i < 49; i++) r1.sunk(SHIP);
  const a2 = createAchievements({ game: 'pirates-cove', defs: ACH_DEFS }); const r2 = R.createRules(a2); posts.length = 0; r2.sunk(SHIP);
  ok(got().includes('sink_50'), 'sunk-ship count survives a reload');
  r2.sunk(SHIP); ok(got().filter((s) => s === 'sink_50').length === 1, 'an unlock is posted once');
  posts.length = 0; listeners.filter((l) => l[0] === 'message').pop()[1]({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(got().includes('sink_50') && got().includes('first_sink'), 'guest-earned unlocks are re-sent on sign-in');
}

// ---- call sites in the game files (the game itself needs WebGL, so each hook is proven statically, inside the right function)
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const os = read('runtime/3d/ffg_openseas3d.js'), cn = read('runtime/net/covenet.js');
const body = (src, head) => { const i = src.indexOf(head); if (i < 0) return ''; const rest = src.slice(i + head.length); const m = rest.search(/\n  (?:function |const [A-Za-z_]+ = |let |\/\/ ──)/); return head + (m < 0 ? rest : rest.slice(0, m)); };
const site = (fnHead, needle, label) => { const b = body(os, fnHead); ok(b.length > 40 && b.includes(needle), 'call site: ' + label + ' (in ' + fnHead.trim() + ')'); };
ok(/createAchievements\(\{ game: "pirates-cove", defs: ACH_DEFS \}\)/.test(os), 'api created with the pirates-cove key');
site('  function sinkNPC(n) {', 'pcAch("sunk", { boss: !!n.boss, level: n.level, hostile: !!n.hostile, rammed: !!n._rammed, squall: storm.intensity > 0.3', 'ship sunk by the player (first_sink, sink_10/50, ram_sink, squall, hard_sink, dreadmaw, rammed_boss)');
ok(/pcAch\("sunk"[^\n]*\n\s*if \(n\.boss\) \{ onBossDefeated/.test(os) && /if \(!n\._npcKill\) pcAch\("sunk"/.test(os), 'sunk hook runs before the boss branch and skips NPC-vs-NPC sinkings');
ok(/n\._rammed = true; sinkNPC\(n\)/.test(os), 'player ram marks _rammed before sinkNPC');
ok(/a\._npcKill = true; sinkNPC\(a\)/.test(os) && /b\._npcKill = true; sinkNPC\(b\)/.test(os), 'ship-vs-ship rams mark _npcKill');
site('  function enterIsland(is) {', 'pcAch("landed")', 'go ashore (first_landing)');
site('  function landBossReward(f) {', 'pcAch("landBoss", night.t > 0.5)', 'Dread Captain down (captain)');
site('  function switchWeapon() {', 'pcAch("weapon", heroWeapon)', 'flintlock drawn');
site('  function heroChargedAttack(dirx, dirz, charge) {', 'pcAch("charged")', 'charged attack');
site('  function sinkPlayer() {', 'pcAch("playerSunk")', 'ship sunk (sunk)');
site('  function buy(kind) {', 'pcAch("bought", kind)', 'shop purchase (first_upgrade, first_crew)');
site('  function tryDig() {', 'pcAch("dug")', 'treasure dug (map_dug)');
site('  function stepFoot(dt) {', 'pcAch("foe")', 'pirate down ashore (first_pirate)');
site('  function stepFoot(dt) {', 'pcAch("chest")', 'chest opened (first_chest)');
site('  function stepFoot(dt) {', 'pcAch("plundered", islands.indexOf(is), islands.filter((x) => !x.isTown).map((x) => islands.indexOf(x)))', 'island plundered (isle_3/10/all)');
ok(/pcAchTick\(dt\);/.test(os) && /pcAch\("tick", \{ level: player\.level, gold: player\.gold \}\)/.test(os), 'level / gold tick hook (level_3/5/8, gold_1000)');
ok(/ach: pcAch,/.test(os) && /api\.ach && api\.ach\("arenaWin"\)/.test(cn) && (cn.match(/api\.ach\("arenaWin"\)/g) || []).length === 2, 'arena win hook (arena_win): solo winner + winning team');
ok(/function _applyEnd\(d\)|_applyEnd\(d\) \{/.test(cn), 'covenet _applyEnd exists');

// ---- facts the descriptions rely on
const lvl = (l) => l <= 0 ? 'Safe' : l <= 2 ? 'Easy' : l <= 4 ? 'Medium' : 'Hard';
ok(/if \(level <= 4\) return \{ tier: "Medium"/.test(os) && lvl(R.HARD_LEVEL) === 'Hard' && lvl(R.HARD_LEVEL - 1) === 'Medium', 'HARD_LEVEL 5 matches diffOf()');
ok(/player\.level < 8/.test(os) && R.GOAL.lv8 === 8, 'flagship swap happens at ship level 8');
ok(/const LAND_BOSS_CHANCE|LAND_BOSS_CHANCE/.test(os) && /night\.t < 0\.5\) return/.test(os), 'Dread Captain only walks at night');
ok(/"islands": 18/.test(fs.readFileSync(path.join(root, 'content.json'), 'utf8').replace(/\s+/g, ' ')), 'content.json: 18 islands');

// ---- slugs in achievements.json == slugs the rules unlocked
const a = [...all].sort(), b = slugs.slice().sort();
ok(JSON.stringify(a) === JSON.stringify(b), 'slugs unlocked by the driven rules == achievements.json (' + a.length + ' vs ' + b.length + '; missing ' + JSON.stringify(b.filter((x) => !all.has(x))) + ', extra ' + JSON.stringify(a.filter((x) => !b.includes(x))) + ')');
console.log("pirates-cove ach_rules.test: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
