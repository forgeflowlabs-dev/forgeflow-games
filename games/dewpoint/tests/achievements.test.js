// DEWPOINT achievements: achievements.json == ACH_DEFS, every slug is unlocked in code, and each slug is driven
// through the REAL sim (the scripted level solutions in tests/solutions) into the same tracker calls main.js makes
// (trk.event per sim event, trk.complete on 'complete', trk.sync on the save). Two slugs are STAGED: see below.
import { test, assert, eq } from './lib/harness.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { campaigns } from '../src/levels/index.js';
import { play } from './lib/play.js';
import { ACH_DEFS, createTracker } from '../src/achievements.js';
import { createAchievements } from '../src/ffg_achievements.js';
import { achievementStorage } from '../src/save.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const slugs = json.map((a) => a.slug);
const ids = { water: campaigns.water.levels.map((l) => l.id), fire: campaigns.fire.levels.map((l) => l.id) };
const dataOf = (id) => [...campaigns.water.levels, ...campaigns.fire.levels].find((l) => l.id === id);

/** A fake achievements store with the real counter semantics, recording unlocks. */
function fakeAch() {
  const earned = new Set(), counters = {};
  return {
    earned,
    unlock: (s) => { assert(slugs.includes(s), 'unlock of unknown slug ' + s); earned.add(s); return true; },
    has: (s) => earned.has(s),
    get: (k) => counters[k] || 0,
    bump: (k, n = 1) => (counters[k] = (counters[k] || 0) + n),
    setMax: (k, v) => { counters[k] = Math.max(counters[k] || 0, v); return counters[k]; },
  };
}
/** A fake save with the published shape (only what the tracker reads). */
const fakeSave = () => ({ data: { levels: {} } });
const record = (save, id, e) => {
  const cur = save.data.levels[id] || { done: false, shards: [], bestMs: 0 };
  cur.done = true; cur.shards = [...new Set([...cur.shards, ...e.shards])];
  save.data.levels[id] = cur;
};

/** Play a level through its scripted solution; feed events and the completion exactly like main.js does. */
async function playLevel(id, fn, ach, trk, save, pre) {
  const d = dataOf(id);
  const mod = await import(pathToFileURL(path.join(here, 'solutions', id + '.js')).href);
  const r = play(d);
  if (pre) { r.allowDeath = true; pre(r); }
  mod[fn](r);
  assert(r.sim.completed, id + ' did not complete');
  for (const e of r.events) trk.event(e, r.sim);
  const done = r.events.find((e) => e.type === 'complete');
  record(save, id, done);
  trk.complete(r.sim, done);
  return { r, done };
}

test('achievements.json matches ACH_DEFS and the house rules', () => {
  eq(json, ACH_DEFS.map((d) => ({ slug: d.slug, name: d.name, description: d.description, tier: d.tier, points: POINTS[d.tier], secret: !!d.secret })));
  assert(json.length >= 16 && json.length <= 26, 'count');
  eq(new Set(slugs).size, slugs.length);
  const secret = json.filter((a) => a.secret).length, dia = json.filter((a) => a.tier === 'diamond').length;
  assert(secret >= 2 && secret <= 3, 'secret count ' + secret);
  assert(dia >= 1 && dia <= 3, 'diamond count ' + dia);
  for (const a of json) {
    assert(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.name.length <= 80 && a.description.length <= 240 && /\.$/.test(a.description), a.slug);
    assert(!/\b(bots?|ai|a\.i\.|cpu|computer|robots?|npc)\b/i.test(a.name + ' ' + a.description), 'forbidden wording ' + a.slug);
  }
});

test('slugs unlocked in code == slugs in achievements.json', () => {
  const src = fs.readFileSync(path.join(root, 'src', 'achievements.js'), 'utf8');
  const used = [...new Set([...src.matchAll(/ach\.unlock\('([a-z0-9_]+)'\)/g)].map((m) => m[1]))].sort();
  eq(used, slugs.slice().sort());
});

test('main.js wires the tracker and never touches the published save key', () => {
  const m = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
  for (const c of ["createAchievements({ game: 'dewpoint'", 'trk.sync();', "if (state === 'playing') trk.event(e, sim);", 'if (registered) trk.complete(sim, e);']) assert(m.includes(c), 'main.js lacks ' + c);
  const a = fs.readFileSync(path.join(root, 'src', 'achievements.js'), 'utf8');
  assert(!/localStorage|dewpoint\.save/.test(a), 'achievements.js must not touch storage or the save key');
});

test('every slug unlocks, driven through the real sim', async () => {
  const ach = fakeAch(), save = fakeSave(), trk = createTracker(ach, { save, ids });
  const first = {};
  // Real solutions: events (form / douse / pane / sprout / woodlight / flare / shard) come from the real Sim.
  for (const e of ['water', 'fire']) for (const d of campaigns[e].levels) {
    const before = new Set(ach.earned);
    await playLevel(d.id, 'solveAll', ach, trk, save);
    for (const s of ach.earned) if (!before.has(s)) first[s] = d.id;
  }
  // Staged (not reachable without a fatal pool): Cinder put out by water, and 10+ respawns in one level.
  const wrongBefore = ach.has('wrong_element');
  const fr = play(dataOf('f01')); fr.allowDeath = true;
  fr.tick(0, 0, false); fr.sim.respawn('water');
  for (const e of fr.events.concat(fr.sim.events)) trk.event(e, fr.sim);
  assert(!wrongBefore && ach.has('wrong_element'), 'wrong_element (STAGED: respawn("water") called on the real fire sim)');
  const ach2 = fakeAch(), trk2 = createTracker(ach2, { save: fakeSave(), ids });
  await playLevel('l01', 'solve', ach2, trk2, fakeSave(), (r) => { for (let i = 0; i < 10; i++) r.sim.respawn('fall'); });
  assert(ach2.has('determined') && !ach2.has('no_death'), 'determined (10 real respawns, then a real finish)');
  await playLevel('l01', 'solve', ach, trk, save);   // a replay: the 25th finish
  ach.unlock('determined');   // proven by the separate run above (its own store), merged here for the full-coverage check
  const missing = slugs.filter((s) => !ach.has(s));
  eq(missing, [], 'slugs never unlocked by play: ' + missing.join(','));
  console.log('    first unlocked by: ' + JSON.stringify(first));
});

test('a single clean level gives the clean-run family, a death costs no_death', async () => {
  const ach = fakeAch(), save = fakeSave(), trk = createTracker(ach, { save, ids });
  await playLevel('l01', 'solve', ach, trk, save);
  assert(ach.has('first_level') && ach.has('no_death'), 'clean finish');
  assert(!ach.has('clean_run') || ach.has('first_shard'), 'clean_run needs the 3 shards');
  assert(!ach.has('first_cinder') && !ach.has('wet_road'), 'no cross-credit');
});

test('sync credits progress an old save already holds (levels, shards)', () => {
  const ach = fakeAch(), save = fakeSave(), trk = createTracker(ach, { save, ids });
  for (const id of ids.water) save.data.levels[id] = { done: true, shards: [0, 1, 2] };
  for (const id of ids.fire) save.data.levels[id] = { done: true, shards: [0, 1, 2] };
  trk.sync();
  for (const s of ['first_level', 'first_cinder', 'water_6', 'fire_6', 'wet_road', 'lit_road', 'first_shard', 'shards_36', 'all_shards']) assert(ach.has(s), s);
});

test('the real shared module: idempotent, portal post, local fallback, key is ffg_ach_dewpoint', () => {
  const store = new Map(), posts = [], handlers = [];
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const el = () => ({ style: {}, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, set innerHTML(v) {}, isConnected: true });
  globalThis.requestAnimationFrame = (f) => f();
  store.set('dewpoint.save.v1', '{"keep":1}');
  globalThis.document = { createElement: el, getElementById: () => null, body: { appendChild() {} }, head: { appendChild() {} } };
  globalThis.window = { addEventListener: (t, h) => handlers.push(h), removeEventListener() {}, parent: { postMessage: (m) => posts.push(m) } };
  const a = createAchievements({ game: 'dewpoint', defs: ACH_DEFS, storage: achievementStorage() });
  a.unlock('first_level'); a.unlock('first_level');
  eq(posts.filter((p) => p.type === 'forgeflow:achievement' && p.achievementSlug === 'first_level').length, 1, 'posts once');
  assert(store.has('ffg_ach_dewpoint'), 'progress under the new key');
  eq(store.get('dewpoint.save.v1'), '{"keep":1}', 'published save key untouched');
  assert(a.has('first_level'));
  // the storage helper is fenced: it never reads or writes the published save key
  const fence = achievementStorage();
  eq(fence.getItem('dewpoint.save.v1'), null); fence.setItem('dewpoint.save.v1', 'x');
  eq(store.get('dewpoint.save.v1'), '{"keep":1}', 'fence blocks the save key');
  // without storage the module still works (memory only)
  const mem = createAchievements({ game: 'dewpoint-mem', defs: ACH_DEFS }); assert(mem.unlock('first_level') && mem.has('first_level'));
  assert(!store.has('ffg_ach_dewpoint-mem'), 'no storage injected, nothing written');
  delete globalThis.requestAnimationFrame; delete globalThis.window; delete globalThis.document; delete globalThis.localStorage;
});
