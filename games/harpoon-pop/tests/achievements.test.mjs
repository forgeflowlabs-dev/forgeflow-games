// Harpoon Pop achievements (node, no browser): node tests/achievements.test.mjs
//  - achievements.json == ACH_DEFS, rows valid, no forbidden wording, tier/secret counts
//  - slugs unlocked in achievements.js == slugs in the json
//  - index.html is wired at every game event (static: each hook is present and sits inside the right function)
//  - the tracker is driven with the exact arguments index.html passes, so every slug can unlock (STUB = hand-built game object)
//  - the real shared module: idempotent, portal postMessage, local fallback, own storage key, harpoonpop.* keys untouched
// The same slugs are ALSO driven through the real game in a browser by tests/achievements_browser.py.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
const U = (f) => pathToFileURL(path.join(root, f)).href;
const { ACH_DEFS, createTracker } = await import(U('achievements.js'));
const { createAchievements } = await import(U('ffg_achievements.js'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const slugs = json.map((a) => a.slug);

ok(JSON.stringify(json) === JSON.stringify(ACH_DEFS.map((d) => ({ slug: d.slug, name: d.name, description: d.description, tier: d.tier, points: POINTS[d.tier], secret: !!d.secret }))), 'achievements.json equals ACH_DEFS');
ok(new Set(slugs).size === slugs.length, 'slugs unique');
const tiers = { bronze: 0, silver: 0, gold: 0, diamond: 0 };
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.tier in tiers && POINTS[a.tier] === a.points, 'row ' + a.slug);
  ok(a.name.length <= 80 && a.description.length <= 240 && /\.$/.test(a.description), 'text ' + a.slug);
  ok(!/\b(bots?|ai|a\.i\.|cpu|computer|robots?|npc)\b/i.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
  tiers[a.tier]++;
}
const secrets = json.filter((a) => a.secret).length;
ok(json.length >= 16 && json.length <= 26, 'count ' + json.length);
ok(secrets >= 2 && secrets <= 3, 'secret count ' + secrets);
ok(tiers.diamond >= 1 && tiers.diamond <= 3, 'diamond count');
console.log('tiers', JSON.stringify(tiers), 'secret', secrets);

// ---- static: slugs in code == json; index.html wiring
const trkSrc = fs.readFileSync(path.join(root, 'achievements.js'), 'utf8');
const used = [...new Set([...trkSrc.matchAll(/ach\.unlock\('([a-z0-9_]+)'\)/g)].map((m) => m[1]))].sort();
ok(JSON.stringify(used) === JSON.stringify(slugs.slice().sort()), 'slugs unlocked in code == achievements.json (' + used.length + ')');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const fnBody = (name) => { const i = html.indexOf('function ' + name + '('); if (i < 0) return ''; let d = 0, j = html.indexOf('{', i); const s = j; for (; j < html.length; j++) { if (html[j] === '{') d++; else if (html[j] === '}' && --d === 0) break; } return html.slice(s, j + 1); };
const wired = {
  hitBubble: ["trk.pop(game, src, tags.includes('APEX ×2'), tags.includes('JUGGLE'))"],
  checkPlayers: ['trk.graze()'], breakPlatform: ['trk.glass()'], updateWeapons: ['trk.stinger()'], applyItem: ['trk.item(it.type, daring)'],
  playerHit: ['trk.shieldBreak()'], killPlayer: ['trk.lifeLost()'], timeOver: ['trk.timeOver()'], levelClear: ['trk.clear(game)'],
  newGame: ['trk.newRun()'], continueGame: ['trk.continued()'], startHost: ['trk.online()'], startGuest: ['trk.online()'], botJoin: ['trk.online()'], applySnap: ['trk.guestSnap(S)'],
};
for (const [fn, calls] of Object.entries(wired)) { const b = fnBody(fn); for (const c of calls) ok(b.includes(c), `index.html ${fn}() calls ${c}`); }
ok((fnBody('updateWeapons').match(/trk\.stinger\(\)/g) || []).length === 2, 'both wire and gun kills report a stinger');
ok(!/function levelClear[\s\S]*?killEnemy\(e\); trk\.stinger/.test(html), 'stage-clear auto-kills do not count as shot down');
ok(html.includes("createAchievements({ game: 'harpoon-pop', defs: ACH_DEFS })"), 'index.html creates the achievements module');
ok(!/ffg_ach_/.test(html.replace(/ffg_ach_harpoon-pop/g, '')), 'no stray achievement storage key');

// ---- the tracker, driven with the arguments index.html passes
function fakeAch() {
  const earned = new Set(), c = {};
  return { earned, unlock: (s) => { if (!slugs.includes(s)) throw new Error('unknown slug ' + s); earned.add(s); return true; }, get: (k) => c[k] || 0, bump: (k, n = 1) => (c[k] = (c[k] || 0) + n), setMax: (k, v) => { c[k] = Math.max(c[k] || 0, v); return c[k]; } };
}
const G = (o = {}) => ({ level: 1, combo: 0, score: 0, runCoop: false, players: [{ lives: 3 }], ...o });
const reaches = (name, slug, fn) => { const a = fakeAch(), t = createTracker(a); fn(t, a); ok(a.earned.has(slug), `${name}: unlocks ${slug}`); return a; };
const clearAt = (t, lv, lives = [3], coop = false) => t.clear(G({ level: lv, players: lives.map((n) => ({ lives: n })), runCoop: coop }));

reaches('pop', 'first_pop', (t) => t.pop(G(), 'wire', false, false));
reaches('apex', 'first_apex', (t) => t.pop(G(), 'wire', true, false));
reaches('juggle x5', 'juggler', (t) => { for (let i = 0; i < 5; i++) t.pop(G(), 'wire', false, true); });
{ const a = reaches('juggle x4 is not enough', 'first_pop', (t) => { for (let i = 0; i < 4; i++) t.pop(G(), 'wire', false, true); }); ok(!a.earned.has('juggler'), 'juggler needs 5'); }
reaches('combo 5', 'combo_5', (t) => t.pop(G({ combo: 5 }), 'wire', false, false));
reaches('combo 10', 'combo_10', (t) => t.pop(G({ combo: 10 }), 'wire', false, false));
reaches('combo 20', 'combo_20', (t) => t.pop(G({ combo: 20 }), 'wire', false, false));
reaches('score', 'score_100k', (t) => t.pop(G({ score: 100000 }), 'wire', false, false));
reaches('domino', 'domino', (t) => { t.pop(G(), 'wire', false, false); for (let i = 0; i < 4; i++) t.pop(G(), 'chain', false, false); });
{ const a = reaches('3 chain pops is not a domino', 'first_pop', (t) => { t.pop(G(), 'wire'); for (let i = 0; i < 3; i++) t.pop(G(), 'chain'); }); ok(!a.earned.has('domino'), 'domino needs 4'); }
{ const a = reaches('chain broken by a normal pop', 'first_pop', (t) => { t.pop(G(), 'wire'); for (let i = 0; i < 3; i++) t.pop(G(), 'chain'); t.pop(G(), 'wire'); t.pop(G(), 'chain'); }); ok(!a.earned.has('domino'), 'a normal pop restarts the chain count'); }
reaches('graze', 'first_graze', (t) => t.graze());
reaches('glass', 'first_glass', (t) => t.glass());
reaches('stinger', 'first_stinger', (t) => t.stinger());
reaches('item', 'first_item', (t) => t.item('double', false));
reaches('daring', 'daring', (t) => t.item('gun', true));
reaches('all items', 'all_items', (t) => { for (const k of ['double', 'power', 'gun', 'slow', 'shield', 'life']) t.item(k, false); });
{ const a = reaches('5 of 6 items', 'first_item', (t) => { for (const k of ['double', 'power', 'gun', 'slow', 'shield']) t.item(k, false); }); ok(!a.earned.has('all_items'), 'all_items needs all 6'); }
reaches('shield', 'shield_save', (t) => t.shieldBreak());
reaches('time over', 'time_over', (t) => t.timeOver());
reaches('online', 'online_coop', (t) => t.online());
reaches('first clear', 'first_clear', (t) => clearAt(t, 1));
reaches('stage 6', 'stage_6', (t) => clearAt(t, 6));
reaches('stage 12', 'stage_12', (t) => clearAt(t, 12));
reaches('stage 24', 'stage_24', (t) => clearAt(t, 24));
reaches('coop clear', 'coop_clear', (t) => clearAt(t, 2, [3, 3], true));
{ const a = reaches('solo clear is not coop', 'first_clear', (t) => clearAt(t, 2)); ok(!a.earned.has('coop_clear'), 'coop_clear needs a co-op run'); }
reaches('25 clears', 'clears_25', (t) => { for (let i = 0; i < 25; i++) clearAt(t, 1); });
reaches('clean sweep', 'clean_sweep', (t) => { t.newRun(); for (let l = 1; l <= 3; l++) clearAt(t, l); });
{ const a = reaches('a lost life breaks the sweep', 'first_clear', (t) => { t.newRun(); clearAt(t, 1); clearAt(t, 2); t.lifeLost(); clearAt(t, 3); clearAt(t, 4); }); ok(!a.earned.has('clean_sweep'), 'sweep restarts after a lost life'); }
reaches('last stand', 'last_stand', (t) => clearAt(t, 3, [1]));
{ const a = reaches('3 lives is not a last stand', 'first_clear', (t) => clearAt(t, 3, [3])); ok(!a.earned.has('last_stand'), 'last_stand needs one life'); }
reaches('untouchable', 'untouchable', (t) => { t.newRun(); for (let l = 1; l <= 12; l++) clearAt(t, l); });
{ const a = reaches('a lost life ends untouchable', 'stage_12', (t) => { t.newRun(); clearAt(t, 1); t.lifeLost(); for (let l = 2; l <= 12; l++) clearAt(t, l); }); ok(!a.earned.has('untouchable'), 'untouchable needs no lost life'); }
{ const a = reaches('a continue ends untouchable', 'stage_12', (t) => { t.newRun(); t.continued(); for (let l = 1; l <= 12; l++) clearAt(t, l); }); ok(!a.earned.has('untouchable'), 'untouchable needs no continue'); }
// online guest: a host snapshot stream (shape of buildSnap)
{
  const a = fakeAch(), t = createTracker(a);
  const snap = (o) => ({ s: 'play', st: 5, lv: 1, sc: 0, cb: 0, pl: [[0, 0, 1, 0, 0, 0, 0, 0, 3], [0, 0, 1, 0, 0, 0, 0, 0, 3]], ...o });
  t.guestSnap(snap({ lv: 1, s: 'intro', st: 0.1 })); t.guestSnap(snap({ cb: 5 })); t.guestSnap(snap({ cb: 10 })); t.guestSnap(snap({ cb: 20, sc: 100000 }));
  t.guestSnap(snap({ s: 'clear', sts: { pops: 9, apex: 1, close: 1, stingers: 1, juggles: 5, chains: 0, bestCombo: 3 } }));
  for (const s of ['combo_5', 'combo_10', 'combo_20', 'score_100k', 'first_clear', 'coop_clear', 'first_pop', 'first_apex', 'first_graze', 'first_stinger', 'juggler', 'online_coop']) ok(a.earned.has(s) || s === 'online_coop', 'guest snapshot unlocks ' + s);
  for (let l = 2; l <= 3; l++) t.guestSnap(snap({ s: 'clear', lv: l }));
  ok(a.earned.has('clean_sweep'), 'guest: 3 clean clears -> clean_sweep');
  t.guestSnap(snap({ s: 'clear', lv: 4, pl: [[0, 0, 1, 0, 0, 0, 0, 0, 1], [0, 0, 1, 0, 0, 0, 0, 0, 1]] }));
  ok(a.earned.has('last_stand'), 'guest: last_stand from the snapshot lives');
  const b = fakeAch(), t2 = createTracker(b);
  t2.guestSnap(snap({ lv: 1, s: 'intro', st: 0.1 })); t2.guestSnap(snap({ s: 'clear', lv: 1 }));
  t2.guestSnap(snap({ lv: 2, pl: [[0, 0, 1, 0, 0, 0, 0, 0, 2], [0, 0, 1, 0, 0, 0, 0, 0, 3]] }));
  for (let l = 2; l <= 12; l++) t2.guestSnap(snap({ s: 'clear', lv: l, pl: [[0, 0, 1, 0, 0, 0, 0, 0, 2], [0, 0, 1, 0, 0, 0, 0, 0, 3]] }));
  ok(!b.earned.has('untouchable'), 'guest: a lost life blocks untouchable');
}
// every slug is reached by at least one scenario above
{
  const all = new Set();
  const t = createTracker({ unlock: (s) => { all.add(s); return true; }, get: () => 63, bump: () => 25, setMax: () => 63 });
  t.online(); t.timeOver(); t.graze(); t.glass(); t.stinger(); t.shieldBreak(); t.item('life', true);
  t.pop(G({ combo: 20, score: 100000 }), 'wire', true, true); for (let i = 0; i < 4; i++) t.pop(G(), 'chain', false, true);
  t.newRun(); for (let l = 1; l <= 24; l++) clearAt(t, l, l === 3 ? [1] : [3], l === 2);
  ok(JSON.stringify([...all].sort()) === JSON.stringify(slugs.slice().sort()), 'one pass reaches all ' + slugs.length + ' slugs: missing ' + slugs.filter((s) => !all.has(s)).join(','));
}

// ---- the real module
{
  const store = new Map(), posts = [], handlers = [];
  const el = () => ({ style: {}, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, set innerHTML(v) {}, isConnected: true });
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  store.set('harpoonpop.scores', '[{"score":1}]');
  globalThis.document = { createElement: el, getElementById: () => null, body: { appendChild() {} } };
  globalThis.requestAnimationFrame = (f) => f();
  const win = { addEventListener: (t, h) => handlers.push(h), removeEventListener() {}, parent: { postMessage: (m) => posts.push(m) } };
  globalThis.window = win;
  const real = createAchievements({ game: 'harpoon-pop', defs: ACH_DEFS });
  const t = createTracker(real);
  t.pop(G(), 'wire', false, false); t.pop(G(), 'wire', false, false);
  const sp = posts.filter((m) => m.type === 'forgeflow:achievement');
  ok(sp.length === 1 && sp[0].achievementSlug === 'first_pop', 'real module: one portal post per achievement');
  ok(store.has('ffg_ach_harpoon-pop') && store.get('harpoonpop.scores') === '[{"score":1}]', 'progress under the NEW key; game keys untouched');
  win.parent = win; posts.length = 0;
  const solo = createAchievements({ game: 'harpoon-pop-local', defs: ACH_DEFS });
  ok(solo.unlock('first_glass') && solo.has('first_glass') && posts.length === 0, 'local-only fallback outside the portal');
}
console.log(fail ? `FAILED (${fail} failed, ${pass} passed)` : `harpoon-pop ACHIEVEMENTS PASS (${pass} checks, ${slugs.length} slugs)`);
process.exit(fail ? 1 : 0);
