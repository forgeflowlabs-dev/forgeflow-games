// Ember Sanctum achievements: achievements.json == the JS defs == the slugs the code can unlock; every slug is DRIVEN here through the
// real attach() wrappers on a stand-in game object (the shipped game is a built bundle), and the hooks' targets are proven present in the
// shipped bundle.   node games/ember-sanctum/ember_achievements.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };

// ---- browser stand-ins
let posts = [], toasts = 0, listeners = [];
class El { constructor() { this.style = {}; this.children = []; this.isConnected = true; }
  setAttribute(k) { if (k === 'role') toasts++; } appendChild(c) { this.children.push(c); } remove() {} addEventListener() {} querySelector() { return new El(); }
  set innerHTML(v) { this.children = [new El(), new El(), new El()]; } }
function freshEnv(stored) {
  posts = []; toasts = 0; listeners = [];
  const store = new Map(stored ? Object.entries(stored) : []);
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  globalThis.window = { __EMBER_ACH_TEST__: true, parent: { postMessage: (m) => posts.push(m) }, addEventListener: (t, f) => listeners.push([t, f]), removeEventListener() {} };
  globalThis.document = { createElement: () => new El(), getElementById: () => null, body: new El() };
  globalThis.requestAnimationFrame = (f) => f();
  globalThis.setTimeout = () => 0;
  return store;
}
freshEnv();
const M = await import('./ember_achievements.js');
const { createAchievements } = await import('./ffg_achievements.js');
const slugsPosted = () => posts.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);

// ---- the lists agree
const json = JSON.parse(fs.readFileSync(path.join(here, 'achievements.json'), 'utf8'));
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
ok(JSON.stringify(M.ACH_DEFS) === JSON.stringify(json.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }))), 'JS defs equal achievements.json');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length && slugs.length >= 16 && slugs.length <= 26, 'unique slugs, 16..26 (' + slugs.length + ')');
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(typeof a.secret === 'boolean' && a.name && a.description && a.name.length <= 80 && a.description.length <= 240, 'fields ' + a.slug);
  ok(!/\b(bots?|ai|a\.i\.|computer|cpu|npcs?)\b/i.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
}
const tiers = {}; json.forEach((a) => { tiers[a.tier] = (tiers[a.tier] || 0) + 1; });
const secrets = json.filter((a) => a.secret).length;
ok(tiers.diamond >= 1 && tiers.diamond <= 3 && secrets >= 2 && secrets <= 3, 'diamond 1-3, secret 2-3: ' + JSON.stringify(tiers) + ' secret ' + secrets);

// ---- the shipped bundle really contains every hook target and the game's own achievement list (same ids, names, texts)
const bundle = fs.readFileSync(path.join(here, 'assets', 'index-57209ede.js'), 'utf8');
for (const id of M.NATIVE_IDS) {
  const j = json.find((a) => a.slug === id);
  ok(!!j, 'native id has a published slug ' + id);
  ok(bundle.includes('{id:"' + id + '",name:"' + (j && j.name) + '",desc:"' + (j && j.description) + '"'), 'bundle has native achievement text identical to the json: ' + id);
}
for (const m of ['achievementToast(', '_endRun(', '_endPvp(', '_rlTryRevive(', '_rlStartRun(']) ok(bundle.includes(m), 'bundle defines ' + m);
ok(/window\.__emberSanctum=/.test(bundle), 'bundle exposes window.__emberSanctum');
ok(/this\._endPvp\(/.test(bundle) && /this\._rlTryRevive\(/.test(bundle) && /this\._rlStartRun\(/.test(bundle) && /this\.ui2\?\.achievementToast\(/.test(bundle), 'bundle calls the hooked methods through `this.` (instance wrappers are seen)');
ok(/this\.pvp\.mode|\.mode==="rush"|mode==="last"|"rush"/.test(bundle) && bundle.includes('"last"'), 'bundle has the rush / last pvp mode ids');
ok(fs.readFileSync(path.join(here, 'index.html'), 'utf8').includes('<script type="module" src="./ember_achievements.js"></script>'), 'index.html loads ember_achievements.js');

// ---- stand-in game with the same method names the wrappers hook
function mkGame(over) {
  const g = Object.assign({
    ui2: { achievementToast() {} }, meta: { achievements: {}, runsStarted: 0 }, pvp: null, classId: 'warrior', heat: 0, _revive: false,
    _endRun() {}, _endPvp() { if (this.pvp) this.pvp.over = true; }, _rlTryRevive() { return this._revive; }, _rlStartRun() { this.meta.runsStarted++; },
  }, over || {});
  return g;
}
function mk(over, stored) {
  freshEnv(stored);
  const ach = createAchievements({ game: 'ember-sanctum', defs: M.ACH_DEFS });
  const game = mkGame(over);
  M.attach(game, ach);
  posts.length = 0; toasts = 0;      // ignore the whoami + backfill noise
  return { ach, game };
}
const unlockedAll = new Set();
const fires = (label, slug, fn, ctx) => { const c = ctx || mk(); fn(c.game, c.ach); const s = slugsPosted(); ok(s.includes(slug), 'FIRES ' + label + ' -> ' + slug + ' (posted ' + JSON.stringify(s) + ')'); s.forEach((x) => unlockedAll.add(x)); return c; };
const quiet = (label, slug, fn, ctx) => { const c = ctx || mk(); fn(c.game, c.ach); ok(!slugsPosted().includes(slug), 'QUIET ' + label + ' -> not ' + slug); };

// 1. the game's own 20: its achievementToast(def) call files the same slug, without a second toast
for (const id of M.NATIVE_IDS) {
  const c = mk();
  c.game.ui2.achievementToast({ id, name: 'x', desc: 'y' });
  ok(JSON.stringify(slugsPosted()) === JSON.stringify([id]) && toasts === 0, 'native ' + id + ' filed once, no duplicate toast');
  unlockedAll.add(id);
  c.game.ui2.achievementToast({ id });
  ok(slugsPosted().length === 1, 'native ' + id + ' idempotent');
}
quiet('unknown native id', 'first_blood', (g) => g.ui2.achievementToast({ id: 'not_ours' }));

// 2. class_trio: a Warden defeated by each champion (needs all three, not the same one thrice)
{
  const c = mk();
  for (const cl of ['warrior', 'warrior', 'mage']) { c.game.classId = cl; c.game._endRun(true); }
  ok(!slugsPosted().includes('class_trio'), 'QUIET class_trio with only two champions');
  c.game.classId = 'rogue'; c.game._endRun(false);
  ok(!slugsPosted().includes('class_trio'), 'QUIET class_trio on a lost run');
  c.game.pvp = { mode: 'duel', over: false }; c.game._endRun(true); c.game.pvp = null;
  ok(!slugsPosted().includes('class_trio'), 'QUIET class_trio from a pvp end');
  c.game._endRun(true);
  ok(slugsPosted().includes('class_trio'), 'FIRES class_trio on the third champion');
  slugsPosted().forEach((x) => unlockedAll.add(x));
  ok(toasts === 1, 'class_trio shows the portal toast (the game has none for it)');
}
// 3. ashen_sovereign: won a realm on Heat 5 only
quiet('heat 4 win', 'ashen_sovereign', (g) => { g.heat = 4; g._endRun(true); });
quiet('heat 5 loss', 'ashen_sovereign', (g) => { g.heat = 5; g._endRun(false); });
fires('heat 5 win', 'ashen_sovereign', (g) => { g.heat = 5; g._endRun(true); });
// 4. rush_win / last_win: only on a won match of that mode
quiet('rush lost', 'rush_win', (g) => { g.pvp = { mode: 'rush', over: false }; g._endPvp(false); });
quiet('duel won is not rush', 'rush_win', (g) => { g.pvp = { mode: 'duel', over: false }; g._endPvp(true); });
quiet('already-ended match', 'rush_win', (g) => { g.pvp = { mode: 'rush', over: true }; g._endPvp(true); });
fires('rush won', 'rush_win', (g) => { g.pvp = { mode: 'rush', over: false }; g._endPvp(true); });
quiet('last lost', 'last_win', (g) => { g.pvp = { mode: 'last', over: false }; g._endPvp(false); });
fires('last won', 'last_win', (g) => { g.pvp = { mode: 'last', over: false }; g._endPvp(true); });
// 5. reborn: only when the revive really fired
quiet('no revive', 'reborn', (g) => { g._revive = false; g._rlTryRevive(); });
fires('revive fired', 'reborn', (g) => { g._revive = true; g._rlTryRevive(); });
// 6. runs_25: the 25th started run, not the 24th; old saves credited at attach
quiet('24 runs', 'runs_25', (g) => { for (let i = 0; i < 24; i++) g._rlStartRun(); });
fires('25 runs', 'runs_25', (g) => { for (let i = 0; i < 25; i++) g._rlStartRun(); });
{
  freshEnv();
  const ach = createAchievements({ game: 'ember-sanctum', defs: M.ACH_DEFS });
  M.attach(mkGame({ meta: { achievements: { first_blood: 1, legend: 1, bogus: 1 }, runsStarted: 40 } }), ach);
  const s = slugsPosted().sort();
  ok(JSON.stringify(s) === JSON.stringify(['first_blood', 'legend', 'runs_25']) && toasts === 0, 'old save: what it already earned is credited quietly (' + JSON.stringify(s) + ')');
}
// 7. guest -> sign in re-sends what was earned
{
  const c = mk(); c.game.ui2.achievementToast({ id: 'hundred' });
  posts.length = 0;
  const idl = listeners.find((l) => l[0] === 'message')[1];
  idl({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(JSON.stringify(slugsPosted()) === JSON.stringify(['hundred']), 'sign-in re-sends guest-earned slugs');
}
// 8. a throwing hook never breaks the game
{
  const c = mk({ _endRun() { return 'ran'; } });
  ok(c.game._endRun(true) === 'ran', 'wrapped _endRun still returns the original result');
}

// ---- slugs in achievements.json == slugs the code unlocked
const a = [...unlockedAll].sort(), b = slugs.slice().sort();
ok(JSON.stringify(a) === JSON.stringify(b), 'slugs unlocked by the driven code == achievements.json (' + a.length + ' vs ' + b.length + '; missing ' + JSON.stringify(b.filter((x) => !unlockedAll.has(x))) + ', extra ' + JSON.stringify(a.filter((x) => !b.includes(x))) + ')');
ok(M.NATIVE_IDS.length === 20 && M.NATIVE_IDS.every((x) => slugs.includes(x)), 'all 20 native ids published');
console.log('ember_achievements.test: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
