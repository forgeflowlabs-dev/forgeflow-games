// Edge Keeper achievements: node selftest-achievements.mjs
//  - achievements.json == ACH_DEFS, rows valid, no forbidden words, slug sets match what the code unlocks
//  - the REAL sim is driven headlessly (a near-perfect paddle player vs the field) through the same tracker calls game.js makes
//  - the real ffg_achievements.js module: idempotent unlock, portal postMessage, local-only fallback, re-send on sign-in
//  - slugs that a short headless run cannot reach by play are fed the exact event the sim emits (labelled STUB below)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const U = (f) => pathToFileURL(path.join(here, f)).href;
const sim = await import(U('runtime/sim.js'));
const { ACH_DEFS, createTracker } = await import(U('runtime/achievements.js'));
const { CFG } = await import(U('runtime/config.js'));
const { createAchievements } = await import(U('runtime/ffg_achievements.js'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const json = JSON.parse(fs.readFileSync(path.join(here, 'achievements.json'), 'utf8'));
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };

// ---- json / defs
ok(JSON.stringify(json) === JSON.stringify(ACH_DEFS.map((d) => ({ slug: d.slug, name: d.name, description: d.description, tier: d.tier, points: POINTS[d.tier], secret: !!d.secret }))), 'achievements.json equals ACH_DEFS');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length, 'slugs unique');
const tiers = { bronze: 0, silver: 0, gold: 0, diamond: 0 };
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(a.tier in tiers && POINTS[a.tier] === a.points, 'tier/points ' + a.slug);
  ok(a.name && a.name.length <= 80 && a.description && a.description.length <= 240 && /\.$/.test(a.description), 'text ' + a.slug);
  ok(!/\b(bots?|ai|a\.i\.|cpu|computer|robots?|npc)\b/i.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
  tiers[a.tier]++;
}
ok(json.length >= 16 && json.length <= 26, 'count 16..26 (' + json.length + ')');
ok(json.filter((a) => a.secret).length >= 2 && json.filter((a) => a.secret).length <= 3, 'secret count 2..3');
ok(tiers.diamond >= 1 && tiers.diamond <= 3, 'diamond count 1..3');
console.log('tiers', JSON.stringify(tiers), 'secret', json.filter((a) => a.secret).length);

// ---- static: slugs unlocked in code == slugs in json; game.js wires the tracker
const trkSrc = fs.readFileSync(path.join(here, 'runtime/achievements.js'), 'utf8');
const used = new Set([...trkSrc.matchAll(/ach\.unlock\('([a-z0-9_]+)'\)/g)].map((m) => m[1]));
ok(JSON.stringify([...used].sort()) === JSON.stringify(slugs.slice().sort()), 'slugs unlocked in code == achievements.json (' + used.size + ')');
const gameSrc = fs.readFileSync(path.join(here, 'runtime/game.js'), 'utf8');
for (const c of ['trk.start(session.state, { online: false })', 'trk.start(session.state, { online: true })', 'trk.frame(st)', 'trk.frame(session.state)', 'trk.end(session.state)', "createAchievements({ game: 'edge-keeper'"]) ok(gameSrc.includes(c), 'game.js wires ' + c);
const simSrc = fs.readFileSync(path.join(here, 'runtime/sim.js'), 'utf8');
ok(/type: 'place', kind, x, y, color: p\.color, by: p\.id/.test(simSrc), "sim emits place events with by");
ok(/type: 'cache-claim',\s*i, k: kind, by, trap,/.test(simSrc), 'sim emits cache-claim with k / by / trap');

// ---- fake achievements store (same semantics as the real module's unlock / counters)
const how = {};
let mode = 'sim';
function fakeAch() {
  const earned = new Set(), counters = {};
  const known = new Set(slugs);
  return {
    earned, counters,
    unlock(s) { if (!known.has(s)) throw new Error('unknown slug ' + s); if (earned.has(s)) return false; earned.add(s); how[s] = how[s] || mode; return true; },
    bump(k, n) { counters[k] = (counters[k] || 0) + (n == null ? 1 : n); return counters[k]; },
    get(k) { return counters[k] || 0; },
    setMax(k, v) { if (v > (counters[k] || 0)) counters[k] = v; return counters[k] || 0; },
  };
}
const ach = fakeAch();
const trk = createTracker(ach);

// ---- headless match driver: exactly the calls game.js makes (start, frame after every step, end when over)
function bestT(st) {
  const a = st.verts[0], b = st.verts[1 % st.verts.length];
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
  const ball = st.balls.slice().sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy))[0];
  return ball ? sim.paddleTFromWorld(st, 0, ball.x, ball.y) : null;
}
function findSpot(st) {
  for (let r = 0; r <= 130; r += 10) for (let a = 0; a < 6.28; a += 0.4) { const x = Math.cos(a) * r, y = Math.sin(a) * r; if (sim.canPlaceAt(st, x, y)) return { x, y }; }
  return null;
}
function play({ seats = 8, seed = 1, humans = 1, online = false, player = 'perfect', saboteur = false, maxT = 1500 }) {
  const st = sim.createMatch({ seats, humans, seed, youName: 'ME' });
  trk.start(st, { online });
  let t = 0; const kinds = ['peg', 'well', 'spin']; let placed = 0;
  while (st.phase !== 'over' && t < maxT) {
    const you = st.players[0];
    const cmd = { paddleT: null, paddleDelta: 0 };
    if (!you.dead) cmd.paddleT = player === 'perfect' ? bestT(st) : 0.04;
    else if (saboteur && st.phase === 'play' && st.time >= you.placeAt && placed < 3) {
      const sp = findSpot(st);
      if (sp) { cmd.place = { x: sp.x, y: sp.y, kind: kinds[placed] }; placed++; }
    }
    sim.stepMatch(st, cmd, 1 / 60); t += 1 / 60;
    trk.frame(st);
  }
  if (st.phase === 'over') trk.end(st);
  return st;
}
const won = (st) => st.winner && st.winner.id === 0;

// 1) real matches, near-perfect player, Classic and Arena, until every sim-reachable slug has fired (capped)
const simReach = ['first_catch', 'first_ko', 'first_win', 'win_classic', 'win_arena', 'rally_10', 'rally_25', 'ko_3', 'untouched', 'arena_untouched', 'last_life', 'matches_10', 'wins_10', 'wins_25'];
let runs = 0;
for (let seed = 1; seed <= 90 && !simReach.every((s) => ach.earned.has(s)); seed++) {
  for (const seats of [8, 20]) { play({ seats, seed }); runs++; }
}
console.log('real matches played:', runs, ' wins counter:', ach.get('wins'), ' matches counter:', ach.get('matches'));
for (const s of simReach) ok(ach.earned.has(s), 'DRIVEN (real sim): ' + s);
// 2) a player who never defends gets knocked out first at least once (first_out) - real sim
for (let seed = 1; seed <= 40 && !ach.earned.has('first_out'); seed++) play({ seats: 8, seed, player: 'idle' });
ok(ach.earned.has('first_out'), 'DRIVEN (real sim): first_out');
// 3) dead player sabotage: real sim, the player is out and places a bumper, a warp and a spinner
for (let seed = 1; seed <= 40 && !ach.earned.has('toolkit'); seed++) play({ seats: 8, seed, player: 'idle', saboteur: true });
ok(ach.earned.has('first_sabotage') && ach.earned.has('toolkit'), 'DRIVEN (real sim): first_sabotage + toolkit');
// 4) Local 2P finished (humans: 2) and online match started + won (real sim, tracker told online:true)
play({ seats: 8, seed: 3, humans: 2 });
ok(ach.earned.has('couch_rival'), 'DRIVEN (real sim): couch_rival');
for (let seed = 1; seed <= 20 && !ach.earned.has('online_win'); seed++) play({ seats: 8, seed, online: true });
ok(ach.earned.has('online_debut') && ach.earned.has('online_win'), 'DRIVEN (real sim, online flag): online_debut + online_win');

// 5) cache slugs fired during the real Arena matches above (the ball hits the spinning core); here a FRESH store gets the exact
//    sim event shapes, to prove they unlock only for your claims and only at the right moment. ko_4 is a STUB (state: 4 KOs).
mode = 'stub';
{
  const a3 = fakeAch(); const t3 = createTracker(a3);
  const st = sim.createMatch({ seats: 20, humans: 1, seed: 5, youName: 'ME' });
  t3.start(st, { online: false });
  const ev = (e) => { st.events = [e]; t3.frame(st); st.events = []; };
  ev({ type: 'cache-claim', i: 0, k: 'surge', by: 0, trap: false });
  ev({ type: 'cache-claim', i: 1, k: 'wide', by: 1, trap: false });          // somebody else's claim must NOT count
  ok(a3.earned.has('first_cache') && !a3.earned.has('caches_all'), 'cache: first_cache fires, caches_all quiet after one prize (+ a rival claim)');
  ev({ type: 'cache-claim', i: 1, k: 'wide', by: 0, trap: false });
  ok(!a3.earned.has('caches_all') && !a3.earned.has('sprung'), 'cache: caches_all quiet after two prizes; a prize is not a trap');
  ev({ type: 'cache-claim', i: 2, k: 'split', by: 0, trap: false });
  ok(a3.earned.has('caches_all'), 'cache: caches_all fires on the third prize kind');
  ev({ type: 'cache-claim', i: 3, k: 'shrink', by: 0, trap: true });
  ok(a3.earned.has('sprung'), 'cache: sprung fires on a trap claim');
  st.players[0].kills = 3; t3.frame(st);
  ok(a3.earned.has('ko_3') && !a3.earned.has('ko_4'), 'ko: ko_3 fires at 3, ko_4 quiet');
  st.players[0].kills = 4; t3.frame(st);
  ok(a3.earned.has('ko_4'), 'ko: ko_4 fires at 4 (STUB: kills set directly)');
  how.ko_4 = how.ko_4 || 'stub';
}
for (const s of ['first_cache', 'caches_all', 'sprung']) ok(ach.earned.has(s), 'also reached in the real sim: ' + s);

// every slug fired (ko_4 proven in the stub block above)
for (const s of slugs.filter((x) => x !== 'ko_4')) ok(ach.earned.has(s), 'slug can unlock: ' + s);

// ---- negative cases: nothing fires for the wrong play
{
  const a2 = fakeAch(); const t2 = createTracker(a2);
  const st = sim.createMatch({ seats: 8, humans: 1, seed: 11, youName: 'ME' });
  t2.start(st, { online: false });
  st.events = [{ type: 'hit', id: 3 }, { type: 'place', by: 2, kind: 'peg' }, { type: 'cache-claim', by: 4, k: 'surge', trap: false }];
  t2.frame(st);
  ok(a2.earned.size === 0, 'quiet: rival hits / placements / cache claims unlock nothing for you');
  // a skipped match (2+ walls still alive) is not a finished match and not a win
  st.events = []; st.players[0].dead = true; st.phase = 'over'; st.winner = st.players[1]; st.alive = 5;
  t2.frame(st); t2.end(st);
  ok(!a2.earned.has('couch_rival') && a2.get('matches') === 0 && !a2.earned.has('first_win'), 'quiet: skipped match does not count');
  // losing a finished match counts as played but never as a win
  const t3 = createTracker(a2); const s3 = sim.createMatch({ seats: 8, humans: 1, seed: 12, youName: 'ME' });
  t3.start(s3, { online: false }); s3.players[0].dead = true; s3.players[0].lives = 0; s3.phase = 'over'; s3.alive = 1; s3.winner = s3.players[2];
  t3.end(s3); t3.end(s3);
  ok(a2.get('matches') === 1 && a2.get('wins') === 0 && !a2.earned.has('first_win'), 'quiet: a lost match counts once, never as a win (end() is idempotent)');
}

// ---- the REAL achievements module: idempotent, portal message, local-only fallback, re-send on sign in
{
  const store = new Map(); const posts = []; const handlers = [];
  const el = () => ({ style: {}, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, set innerHTML(v) {}, isConnected: true });
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  store.set('edgekeep_name', 'KEEPME');                                   // an existing published save key
  globalThis.document = { createElement: el, getElementById: () => null, body: { appendChild() {} } };
  globalThis.requestAnimationFrame = (f) => f();
  const win = { addEventListener: (t, h) => handlers.push(h), removeEventListener() {}, parent: { postMessage: (m) => posts.push(m) } };
  globalThis.window = win;
  const real = createAchievements({ game: 'edge-keeper', defs: ACH_DEFS });
  ok(real.unlock('first_win') === true && real.unlock('first_win') === false, 'real module: an achievement unlocks once');
  const slugPosts = posts.filter((m) => m.type === 'forgeflow:achievement');
  ok(slugPosts.length === 1 && slugPosts[0].achievementSlug === 'first_win', 'real module: posts forgeflow:achievement once to the portal');
  ok(store.has('ffg_ach_edge-keeper') && store.get('edgekeep_name') === 'KEEPME', 'progress stored under the NEW key; old key untouched');
  // signed-out / not in a portal frame: local only
  win.parent = win; posts.length = 0;
  const solo = createAchievements({ game: 'edge-keeper-local', defs: ACH_DEFS });
  ok(solo.unlock('first_catch') && solo.has('first_catch') && posts.length === 0, 'local-only fallback outside the portal (no post, still remembered)');
  // guest earns, then signs in -> re-sent
  win.parent = { postMessage: (m) => posts.push(m) }; posts.length = 0;
  const g = createAchievements({ game: 'edge-keeper-guest', defs: ACH_DEFS });
  g.unlock('first_ko'); posts.length = 0;
  for (const h of handlers) h({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(posts.some((m) => m.type === 'forgeflow:achievement' && m.achievementSlug === 'first_ko'), 'earned as a guest -> re-sent when the player signs in');
  // old saves still load: a save in the progress key with unknown extra fields does not break
  store.set('ffg_ach_edge-keeper-old', JSON.stringify({ earned: { first_win: 1 }, extra: 1 }));
  ok(createAchievements({ game: 'edge-keeper-old', defs: ACH_DEFS }).has('first_win'), 'existing progress loads');
}

console.log('how each slug was exercised:', JSON.stringify(how));
console.log(fail ? `ACHIEVEMENTS FAILED ${fail} (pass ${pass})` : `ACHIEVEMENTS PASS (${pass} checks, ${json.length} slugs)`);
process.exit(fail ? 1 : 0);
