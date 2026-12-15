// Cosmic Coils achievements: achievements.json == ach_defs.js == the slugs the rules can unlock; every slug FIRES on the right play and
// stays QUIET on the wrong one; real sim events (eat tier 3 / 9, a death with killer = me) feed the rules; game.js wires every hook.
//   node runtime/sim/ach_rules.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from './serpent.js';
import * as R from './ach_rules.js';
import { ACH_DEFS } from './ach_defs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

// ---- browser stand-ins for ffg_achievements.js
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
  return store;
}
env();
const { createAchievements } = await import('../3d/ffg_achievements.js');
const fresh = () => { env(); const ach = createAchievements({ game: 'cosmic-coils', defs: ACH_DEFS }); posts.length = 0; return { ach, rules: R.createRules(ach) }; };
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

// ---- facts the descriptions rely on, read from the real sim
ok(S.SKINS[R.GHOST_SKIN].name === 'Ghost', 'skin 9 is Ghost');
ok(JSON.stringify(S.BIOMES) === JSON.stringify(R.BIOME_IDS), 'five biomes match the sim');
const kinds = new Set(); for (const b of S.BIOMES) for (let t = 0; t < 4000; t += 3) { const w = S.weatherAt(b, 123, t); if (w.kind !== 'calm') kinds.add(w.kind); for (const k of [w.next]) if (k) kinds.add(k); }
ok(R.WEATHER_KINDS.every((k) => kinds.has(k)) && kinds.size === 10, 'ten weather kinds exist in the sim: ' + [...kinds].sort().join(','));
ok(R.SEVERE.every((k) => R.WEATHER_KINDS.includes(k)), 'severe list is a subset');

// ---- real sim events -> rules
{
  const W = S.createWorld({ seed: 5, biome: 'ember', simulateBots: true });
  S.spawnSnake(W, 0, { isBot: false, name: 'me', skinId: 0 });
  for (let i = 1; i < 6; i++) S.spawnSnake(W, i, { isBot: true });
  S.drainEvents(W);
  const me = S.snakeBySlot(W, 0);
  const feed = (rules) => {
    const evs = S.drainEvents(W);
    for (const ev of evs) {
      if (ev.type === 'eat' && ev.slot === 0) rules.eat(ev, 1);
      if (ev.type === 'death' && ev.killer === 0) rules.coil(S.snakeBySlot(W, ev.slot).isBot === false);
    }
    return evs;
  };
  for (const [tier, slug] of [[3, 'rare_gem'], [9, 'essence'], [1, 'first_gem']]) {
    const c = fresh();
    S.spawnFood(W, { x: me.u.x, y: me.u.y, z: me.u.z }, tier);
    for (let i = 0; i < 20; i++) S.step(W, 1 / 60);
    const evs = feed(c.rules);
    ok(evs.some((e) => e.type === 'eat' && e.slot === 0 && e.tier === tier), 'sim emitted an eat event of tier ' + tier);
    ok(got().includes(slug), 'real sim eat tier ' + tier + ' -> ' + slug); got().forEach((x) => all.add(x));
    S.drainEvents(W);
  }
  const c = fresh();
  S.killSnake(W, S.snakeBySlot(W, 3), 0);
  feed(c.rules);
  ok(got().includes('first_coil'), 'real sim death with killer = me -> first_coil'); got().forEach((x) => all.add(x));
}

// ---- play-by-play
const alive = (o) => Object.assign({ alive: true, mass: 10, boosting: false, skinId: 0, weather: 'calm', weatherI: 0, leader: false, biome: 'verdant' }, o);
const run = (r, sec, o, dt = 0.1) => { for (let t = 0; t < sec; t += dt) r.tick(dt, alive(o)); };
// eating
fires('any gem', 'first_gem', (r) => r.eat({ tier: 1 }, 1));
fires('rare gem', 'rare_gem', (r) => r.eat({ tier: 3 }, 1)); quiet('common gem', 'rare_gem', (r) => r.eat({ tier: 2 }, 1));
fires('essence', 'essence', (r) => r.eat({ tier: 9 }, 1)); quiet('a pellet', 'essence', (r) => r.eat({ tier: 0 }, 1));
fires('chain of 12', 'chain_12', (r) => r.eat({ tier: 1 }, 12)); quiet('chain of 11', 'chain_12', (r) => r.eat({ tier: 1 }, 11));
// boost
fires('boosting', 'first_boost', (r) => run(r, 0.5, { boosting: true })); quiet('not boosting', 'first_boost', (r) => run(r, 5, {}));
quiet('dead while "boosting"', 'first_boost', (r) => r.tick(1, alive({ alive: false, boosting: true })));
// length
for (const [n, slug] of R.LENGTHS) {
  fires('length ' + n, slug, (r) => run(r, 0.2, { mass: Math.ceil(n / 2.4) })); quiet('length ' + (n - 1), slug, (r) => run(r, 0.2, { mass: Math.floor((n - 1) / 2.4) }));
}
ok(R.LEN(10) === 24 && R.LEN(500) === 1200, 'length = mass * 2.4 like the HUD');
// coils
fires('first coil', 'first_coil', (r) => r.coil(false));
quiet('2 coils in a life', 'kills_3', (r) => { r.coil(false); r.coil(false); }); fires('3 coils in a life', 'kills_3', (r) => { r.coil(false); r.coil(false); r.coil(false); });
quiet('3 coils over 3 lives', 'kills_3', (r) => { for (let i = 0; i < 3; i++) { r.tick(0.1, alive({})); r.coil(false); r.died(); r.tick(0.1, alive({ alive: false })); } });
fires('25 coils over lives', 'kills_25', (r) => { for (let i = 0; i < 25; i++) { r.coil(false); if (i % 5 === 4) r.died(); } });
quiet('24 coils', 'kills_25', (r) => { for (let i = 0; i < 24; i++) r.coil(false); });
fires('coil a player', 'online_kill', (r) => r.coil(true)); quiet('coil a computer-free practice serpent', 'online_kill', (r) => r.coil(false));
// rounds
fires('online round', 'online_join', (r) => r.roundStart('online', 'ember')); quiet('practice round', 'online_join', (r) => r.roundStart('practice', 'ember'));
fires('10th round', 'rounds_10', (r) => { for (let i = 0; i < 10; i++) r.roundStart('practice', 'dune'); }); quiet('9 rounds', 'rounds_10', (r) => { for (let i = 0; i < 9; i++) r.roundStart('practice', 'dune'); });
fires('50th round', 'rounds_50', (r) => { for (let i = 0; i < 50; i++) r.roundStart('practice', 'dune'); }); quiet('49 rounds', 'rounds_50', (r) => { for (let i = 0; i < 49; i++) r.roundStart('practice', 'dune'); });
fires('all five biomes', 'biomes_all', (r) => { for (const b of R.BIOME_IDS) r.roundStart('practice', b); }); quiet('four biomes', 'biomes_all', (r) => { for (const b of R.BIOME_IDS.slice(1)) r.roundStart('practice', b); });
quiet('same biome five times', 'biomes_all', (r) => { for (let i = 0; i < 5; i++) r.roundStart('practice', 'ember'); });
// survival / weather
fires('5 minutes alive', 'survive_5min', (r) => run(r, 301, {}, 1)); quiet('4:59 alive', 'survive_5min', (r) => run(r, 299, {}, 1));
quiet('5 minutes over two lives', 'survive_5min', (r) => { run(r, 200, {}, 1); r.tick(1, alive({ alive: false })); run(r, 200, {}, 1); });
fires('15s of a storm', 'storm', (r) => run(r, 16, { weather: 'blizzard', weatherI: 0.9 })); quiet('14s of a storm', 'storm', (r) => run(r, 14, { weather: 'blizzard', weatherI: 0.9 }));
quiet('15s of gentle fireflies', 'storm', (r) => run(r, 30, { weather: 'fireflies', weatherI: 1 })); quiet('15s of faint rain', 'storm', (r) => run(r, 30, { weather: 'rain', weatherI: 0.1 }));
fires('ten weathers', 'weather_all', (r) => { for (const k of R.WEATHER_KINDS) run(r, 0.2, { weather: k, weatherI: 0.8 }); }); quiet('nine weathers', 'weather_all', (r) => { for (const k of R.WEATHER_KINDS.slice(1)) run(r, 0.2, { weather: k, weatherI: 0.8 }); });
quiet('weather seen only faintly', 'weather_all', (r) => { for (const k of R.WEATHER_KINDS) run(r, 0.2, { weather: k, weatherI: 0.2 }); });
// secrets
fires('ghost skin 100', 'ghost', (r) => run(r, 0.2, { mass: 42, skinId: 9 })); quiet('other skin 100', 'ghost', (r) => run(r, 0.2, { mass: 42, skinId: 3 })); quiet('ghost at 90', 'ghost', (r) => run(r, 0.2, { mass: 37, skinId: 9 }));
fires('200 never boosted', 'pacifist', (r) => run(r, 0.2, { mass: 84 })); quiet('200 after boosting', 'pacifist', (r) => { run(r, 0.2, { boosting: true }); run(r, 0.2, { mass: 84 }); });
fires('boost in life 1 does not taint life 2', 'pacifist', (r) => { run(r, 0.2, { boosting: true }); r.died(); r.tick(0.1, alive({ alive: false })); run(r, 0.2, { mass: 84 }); });
// longest serpent
fires('#1 for 20s at 150', 'top_dog', (r) => run(r, 21, { leader: true, mass: 63 })); quiet('#1 but length 100', 'top_dog', (r) => run(r, 40, { leader: true, mass: 42 }));
quiet('#1 for 19s', 'top_dog', (r) => run(r, 19, { leader: true, mass: 63 })); quiet('#1 on and off', 'top_dog', (r) => { for (let i = 0; i < 6; i++) { run(r, 10, { leader: true, mass: 63 }); run(r, 1, { leader: false, mass: 63 }); } });
fires('#1 on all five biomes', 'crown', (r) => { for (const b of R.BIOME_IDS) { r.roundStart('practice', b); run(r, 21, { leader: true, mass: 63, biome: b }); } });
quiet('#1 on four biomes', 'crown', (r) => { for (const b of R.BIOME_IDS.slice(1)) { r.roundStart('practice', b); run(r, 21, { leader: true, mass: 63, biome: b }); } });
// idempotence + counters survive a reload (the api's own storage)
{
  const c = fresh(); c.rules.coil(false); c.rules.coil(false); c.rules.coil(false); c.rules.coil(false);
  ok(got().filter((s) => s === 'first_coil').length === 1, 'an unlock is posted once');
  const store = env(); const a1 = createAchievements({ game: 'cosmic-coils', defs: ACH_DEFS }); const r1 = R.createRules(a1); for (let i = 0; i < 24; i++) r1.coil(false);
  const a2 = createAchievements({ game: 'cosmic-coils', defs: ACH_DEFS }); const r2 = R.createRules(a2); posts.length = 0; r2.coil(false);
  ok(got().includes('kills_25'), 'cumulative coil count survives a reload (25th coil after a restart)');
  const idl = listeners.filter((l) => l[0] === 'message').pop(); posts.length = 0; idl[1]({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(got().includes('kills_25') && got().includes('first_coil'), 'guest-earned unlocks are re-sent on sign-in');
}

// ---- game.js wires every hook (call sites)
const gsrc = fs.readFileSync(path.join(root, 'runtime', '3d', 'game.js'), 'utf8');
const hooks = [
  [/createRules\(this\.ach\)/, 'rules created in init()'],
  [/this\._ach\("roundStart", "practice", biome\)/, 'practice round start'], [/this\._ach\("roundStart", "online", cfg\.biome\)/, 'online round start'],
  [/this\.audio\.eat\(ev\.tier, this\._eatCombo\+\+\);\s*this\._ach\("eat", ev, this\._eatCombo\)/, 'eat event (mine)'],
  [/this\._ach\("died"\)/, 'my death'], [/ev\.killer === this\.mySlot\) \{\s*this\._ach\("coil", sn\.isBot === false\)/, 'I made another serpent crash'],
  [/this\._ach\("tick", dt, \{[^}]*mass: me \? me\.mass : 0[^}]*biome: W\.biome \}\)/, 'per-frame tick'],
  [/ach: this\.ach|this\.ach = createAchievements\(\{ game: "cosmic-coils", defs: ACH_DEFS \}\)/, 'api created with the cosmic-coils key'],
];
for (const [re, m] of hooks) ok(re.test(gsrc), 'game.js hook: ' + m);
ok(/this\.mode = "practice"; this\._runSubmitted = false;\s*this\._ach\("roundStart"/.test(gsrc) && /this\.mode = "online"; this\._runSubmitted = false;\s*this\._ach\("roundStart"/.test(gsrc), 'round hooks sit at the mode switch');

// ---- slugs in achievements.json == slugs the rules unlocked
const a = [...all].sort(), b = slugs.slice().sort();
ok(JSON.stringify(a) === JSON.stringify(b), 'slugs unlocked by the driven rules == achievements.json (' + a.length + ' vs ' + b.length + '; missing ' + JSON.stringify(b.filter((x) => !all.has(x))) + ', extra ' + JSON.stringify(a.filter((x) => !b.includes(x))) + ')');
console.log('cosmic-coils ach_rules.test: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
