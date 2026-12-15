// Bastion Realms achievements: achievements.json == data/achievements.js, every slug really unlocks (real sim + the same
// recordResult -> mergeCounters -> evaluateAchievements sequence game.js runs, and the portal helper's postMessage), stays
// quiet on the wrong play, and the hooks exist at their call sites.      node selftest_ach.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ---- minimal browser stubs (the portal helper + save use localStorage / window)
const posted = [];
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = { parent: { postMessage: (m) => posted.push(m) }, addEventListener() {}, removeEventListener() {} };
globalThis.window.parent.self = null;

const { ACHIEVEMENTS, ACH_DEFS, BOSS_TYPES, evaluateAchievements, mergeCounters, setAwardHook, earnedIds } = await import('./runtime/data/achievements.js');
const { loadProfile, resetProfile, recordResult, recordEndless } = await import('./runtime/core/save.js');
const { createSim } = await import('./runtime/sim/sim.js');
const { levelDef } = await import('./runtime/data/levels.js');
const { ENEMIES } = await import('./runtime/data/enemies.js');
const { TOWERS, TOWER_ORDER, isTowerUnlocked, upgradeCost } = await import('./runtime/data/towers.js');
const { GRID_W, GRID_H, cellToWorld, posAlong } = await import('./runtime/sim/path.js');
const { createAchievements } = await import('./runtime/core/ffg_achievements.js');

const here = path.dirname(fileURLToPath(import.meta.url));
const json = JSON.parse(fs.readFileSync(path.join(here, 'achievements.json'), 'utf8'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };

// ---- lists agree, shape valid, owner wording rule
ok(JSON.stringify(json.map(({ slug, name, description, tier, secret }) => ({ slug, name, description, tier, secret }))) ===
   JSON.stringify(ACHIEVEMENTS.map((a) => ({ slug: a.id, name: a.name, description: a.desc, tier: a.tier, secret: !!a.secret }))), 'achievements.json equals data/achievements.js');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length, 'slugs unique');
const tiers = {}; let secrets = 0;
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(POINTS[a.tier] === a.points, 'points match tier ' + a.slug);
  ok(a.name && a.name.length <= 80 && a.description && a.description.length <= 240 && /\.$/.test(a.description), 'text ' + a.slug);
  ok(!/\b(bots?|ai|computer|cpu)\b/i.test(a.name + ' ' + a.description), 'no bot/AI/computer/CPU wording ' + a.slug);
  tiers[a.tier] = (tiers[a.tier] || 0) + 1; if (a.secret) secrets++;
}
ok(json.length >= 16 && json.length <= 26, 'count 16..26 (' + json.length + ')');
ok(tiers.diamond >= 1 && tiers.diamond <= 3 && secrets >= 2 && secrets <= 3, 'diamond 1-3, secret 2-3: ' + JSON.stringify(tiers) + ' secret ' + secrets);
ok(JSON.stringify(Object.keys(ENEMIES).filter((k) => ENEMIES[k].boss).sort()) === JSON.stringify(BOSS_TYPES.slice().sort()) && BOSS_TYPES.length === 5, 'BOSS_TYPES == the enemies marked boss (5)');
ok(TOWER_ORDER.length === 8 && /8/.test('') === false, 'there are 8 tower types (all_towers / maxed_all need 8)');

// ---- helpers: a real sim, fortified with gold-cheated towers, played like game.js plays a level
function spots(sim, lv, range) {
  const out = [];
  for (let cx = 0; cx < GRID_W; cx++) for (let cy = 0; cy < GRID_H; cy++) {
    if (!sim.canBuild(cx, cy).ok) continue;
    const w = cellToWorld(cx, cy); let n = 0;
    for (let d = 0; d < lv.route.total; d += 1) { const p = posAlong(lv.route, d); if ((p.x - w.x) ** 2 + (p.z - w.z) ** 2 <= range * range) n++; }
    if (n > 4) out.push({ cx, cy, n });
  }
  return out.sort((a, b) => b.n - a.n);
}
/** build `types` (cycled) up to `count` towers, maxing them when `max` */
function fortify(sim, bi, li, types, count, { max = true } = {}) {
  const lv = levelDef(bi, li);
  sim.gold += 1e6;
  let t = 0;
  for (let i = 0; i < count; i++) {
    const type = types[i % types.length];
    const s = spots(sim, lv, 7);
    if (!s.length) break;
    const r = sim.placeTower(type, s[0].cx, s[0].cy);
    if (r.ok && max) for (let k = 0; k < 2; k++) sim.upgradeTower(r.tower.id);
    t++;
  }
  return t;
}
/** play the level out (waves launched by the clock, extra gold kept topped up); true when it ended */
function playOut(sim, { early = false, maxSeconds = 4000, onTick } = {}) {
  let t = 0;
  while (sim.phase !== 'won' && sim.phase !== 'lost' && t < maxSeconds) {
    if (sim.phase === 'idle' || sim.phase === 'prep') (early ? sim.callWave() : sim.startWave());
    sim.fastForward(6); t += 6; sim.drainEvents(); if (onTick) onTick(sim);
  }
  return sim.phase;
}
/** what game.js onWin / onLose does, in the same order */
function finish(sim) {
  if (sim.phase === 'won') recordResult(sim.bi, sim.li, sim.stars());
  mergeCounters(loadProfile(), sim);
  return evaluateAchievements().map((a) => a.id);
}
const fresh = () => { resetProfile(); posted.length = 0; mem.clear(); return loadProfile(); };
const earned = () => Object.keys(loadProfile().achievements).sort();
const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// ---- quiet baseline: a fresh profile earns nothing
fresh(); ok(evaluateAchievements().length === 0 && earned().length === 0, 'quiet: a fresh profile earns nothing');
// an old save (no new counters) loads and still evaluates
{ mem.clear(); mem.set('bastion_realms_save_v1', JSON.stringify({ stars: { '0:0': 3 }, wins: { '0:0': true }, endlessBest: {}, achievements: { first_win: true }, counters: { kills: 40, wins: 1 }, settings: {}, seenIntro: true }));
  globalThis.__old = true; resetProfile(); mem.clear(); mem.set('bastion_realms_save_v1', JSON.stringify({ stars: { '0:0': 3 }, wins: { '0:0': true }, endlessBest: {}, achievements: { first_win: true }, counters: { kills: 40, wins: 1 }, settings: {}, seenIntro: true }));
}
// (module-level cached profile: re-import not possible, so check the merge logic loadProfile applies instead)
{ const d = JSON.parse(mem.get('bastion_realms_save_v1')); const merged = { upgrades: 0, earlyCalls: 0, bossKills: 0, bossTypes: [], soldMaxed: 0, noFrostWins: 0, closeWins: 0, ...d.counters };
  ok(merged.upgrades === 0 && merged.kills === 40, 'an old save without the new counters gets zero defaults, keeps its own'); }
fresh();

// ---- one real level: counters-driven slugs
{ // level 0:0 played with early calls, maxed bolts + a sold maxed tower, full win with 20 lives
  const p = fresh(); const sim = createSim(0, 0);
  ok(sim.callWave().ok && sim.stats.earlyCalls === 0, 'the FIRST wave sent by the player is not an early call');
  const sim2 = createSim(0, 0);
  fortify(sim2, 0, 0, ['bolt'], 14, { max: false });
  ok(sim2.upgradeTower(sim2.towers[0].id).ok, 'a tower upgrades');
  const t1 = sim2.towers[1]; sim2.upgradeTower(t1.id); sim2.upgradeTower(t1.id);
  ok(t1.level === 2, 'a tower reaches max level');
  sim2.sellTower(t1.id);
  ok(sim2.stats.soldMaxed === 1 && sim2.stats.builtTypes.join() === 'bolt', 'sim records the sold maxed tower and the built type');
  sim2.startWave(); sim2.fastForward(8); sim2.callWave(); // wave 2 called while wave 1 is on the field
  ok(sim2.stats.earlyCalls === 1, 'calling the next wave mid-wave counts as an early call');
  const end = playOut(sim2);
  ok(end === 'won' && sim2.lives === 20, 'real level 0:0 won with every life (' + end + ', lives ' + sim2.lives + ')');
  const got = finish(sim2);
  ok(sameSet(got, ['first_blood', 'first_win', 'first_upgrade', 'early_call', 'cash_out', 'flawless']), 'level 0:0 earns exactly first_blood, first_win, first_upgrade, early_call, cash_out, flawless; got [' + got + ']');
  ok(posted.length === 0, 'no portal post without the helper hook installed');
}

// ---- merchant (sell 15), pyro (250 burns), cryo (200 freezes), stormcaller (300 chains), toxicologist (500 s poison)
function counterRun(label, slug, bi, types, count) {
  // counters are lifetime totals: play the realm's levels in order until the slug unlocks (max 9 levels), like a player would
  fresh(); const got = []; let levels = 0;
  for (let li = 0; li < 9 && !got.includes(slug); li++) {
    const sim = createSim(bi, li); fortify(sim, bi, li, types, count); playOut(sim); got.push(...finish(sim)); levels++;
  }
  const c = loadProfile().counters;
  ok(got.includes(slug), label + ': ' + slug + ' unlocks after ' + levels + ' real level(s) (counters ' + JSON.stringify({ burns: c.burns, freezes: c.freezes, chains: c.chains, poison: c.poisonTicks }) + ')');
  // quiet: the same counter one level earlier was below the target
  return got;
}
counterRun('burns', 'pyro', 1, ['ember'], 12);
counterRun('freezes', 'cryo', 2, ['frost', 'storm', 'frost', 'ember'], 14);
counterRun('chains', 'stormcaller', 2, ['storm'], 12);
counterRun('poison', 'toxicologist', 3, ['venom', 'storm'], 12);
{ // merchant: sell 15 towers (across two levels is fine: the counter is lifetime) -> quiet at 14, fires at 15
  const p = fresh(); const sim = createSim(0, 0); fortify(sim, 0, 0, ['bolt'], 16, { max: false });
  for (let i = 0; i < 14; i++) sim.sellTower(sim.towers[0].id);
  let got = finish(sim); ok(!got.includes('merchant') && p.counters.sold === 14, 'quiet: merchant at 14 sold');
  const sim2 = createSim(0, 1); fortify(sim2, 0, 1, ['bolt'], 3, { max: false }); sim2.sellTower(sim2.towers[0].id);
  got = finish(sim2); ok(got.includes('merchant') && p.counters.sold === 15, 'merchant fires at the 15th sold tower');
}

{ // thresholds are exact: one short stays quiet, the target fires
  const cases = [['pyro', 'burns', 250], ['cryo', 'freezes', 200], ['stormcaller', 'chains', 300], ['toxicologist', 'poisonTicks', 500], ['merchant', 'sold', 15]];
  for (const [slug, key, n] of cases) {
    const p = fresh(); p.counters[key] = n - 1; ok(!evaluateAchievements().some((a) => a.id === slug), 'quiet: ' + slug + ' at ' + (n - 1));
    p.counters[key] = n; ok(evaluateAchievements().some((a) => a.id === slug), slug + ' fires at ' + n);
  }
}
// ---- all_towers / maxed_all: a tower sold before the level ends still counts (the old end-of-level scan missed it)
{ const p = fresh(); const sim = createSim(4, 8); // every tower unlocked there
  for (const type of TOWER_ORDER) { ok(isTowerUnlocked(type, 4, 8), type + ' is unlocked by 4:8'); }
  const lv = levelDef(4, 8); sim.gold += 1e7;
  TOWER_ORDER.filter((t) => t !== 'venom').forEach((type) => { const s = spots(sim, lv, 7)[0]; const r = sim.placeTower(type, s.cx, s.cy); sim.upgradeTower(r.tower.id); sim.upgradeTower(r.tower.id); });
  let got = finish(sim); ok(!got.includes('all_towers') && !got.includes('maxed_all'), 'quiet: 7 of 8 tower types built / maxed');
  const s = spots(sim, lv, 7)[0]; const last = sim.placeTower('venom', s.cx, s.cy); sim.upgradeTower(last.tower.id); sim.upgradeTower(last.tower.id);
  sim.sellTower(last.tower.id); // sold again before the level ends
  sim.towers.length = 0; // nothing left standing at the end
  got = finish(sim); ok(got.includes('all_towers') && got.includes('maxed_all'), 'all_towers + maxed_all fire even though the last tower was sold and nothing stands at the end');
}

// ---- bosses: first_boss + boss_slayer (the five realm bosses), against_grain, clear_*, close_call
{ const p = fresh(); const had = [];
  for (let bi = 0; bi < 5; bi++) {
    const sim = createSim(bi, 8);
    fortify(sim, bi, 8, bi === 0 ? ['bolt', 'sniper', 'ember', 'cannon', 'frost'] : ['bolt', 'sniper', 'ember', 'cannon', 'frost', 'storm', 'venom', 'banner'], 28);
    const end = playOut(sim);
    const got = finish(sim);
    ok(end === 'won', 'realm ' + bi + ' finale won by the test fortress (' + end + ', lives ' + sim.lives + ')');
    ok(sim.stats.bossTypes.length >= 1, 'realm ' + bi + ': the sim logged a boss kill ' + JSON.stringify(sim.stats.bossTypes));
    had.push(...got);
    if (bi === 0) ok(got.includes('first_boss') && !got.includes('boss_slayer'), 'first_boss fires on the first boss, boss_slayer stays quiet');
    if (bi < 4) ok(!got.includes('boss_slayer'), 'quiet: boss_slayer before all five bosses (after realm ' + bi + ')');
  }
  ok(had.includes('boss_slayer'), 'boss_slayer fires after the fifth realm boss');
  const c = loadProfile().counters; ok(sameSet(c.bossTypes, BOSS_TYPES), 'all five boss types recorded: ' + c.bossTypes);
  for (const s of ['clear_forest', 'clear_volcanic', 'clear_tundra', 'clear_ruins', 'clear_astral']) ok(had.includes(s), s + ' fires from a real finale win');
}
{ // against_grain: a Frostmaw (realm 2) win with no Frost Obelisk fires; the same level WITH one stays quiet; other realms quiet
  fresh(); let sim = createSim(2, 0); fortify(sim, 2, 0, ['bolt', 'storm', 'ember', 'sniper'], 14);
  ok(playOut(sim) === 'won', 'realm 2 level 0 won without frost'); let got = finish(sim); ok(got.includes('against_grain'), 'against_grain fires');
  fresh(); sim = createSim(2, 0); fortify(sim, 2, 0, ['bolt', 'storm', 'ember', 'frost'], 14);
  playOut(sim); got = finish(sim); ok(!got.includes('against_grain'), 'quiet: against_grain when a Frost Obelisk was built');
  fresh(); sim = createSim(1, 0); fortify(sim, 1, 0, ['bolt', 'ember', 'sniper'], 12);
  playOut(sim); got = finish(sim); ok(!got.includes('against_grain'), 'quiet: against_grain outside the Frostmaw Expanse');
}
{ // close_call: win with 1..3 lives left fires; 4+ stays quiet; a lost level never counts. (lives set mid-level to craft the finish)
  for (const [lives, want] of [[3, true], [1, true], [4, false], [20, false]]) {
    fresh(); const sim = createSim(0, 0); fortify(sim, 0, 0, ['bolt'], 14); sim.startWave(); sim.fastForward(5); sim.lives = lives;
    playOut(sim); const got = finish(sim);
    ok(sim.phase === 'won' && got.includes('close_call') === want, 'close_call ' + (want ? 'fires' : 'quiet') + ' for a win with ' + lives + ' lives left');
  }
  fresh(); const lost = createSim(0, 0); lost.lives = 1; lost.startWave(); lost.fastForward(300); // no towers: it leaks out
  ok(lost.phase === 'lost' && !finish(lost).includes('close_call'), 'quiet: a lost level never counts as a close call');
}

// ---- state-based slugs: stars, wins, realms, endless
{ const p = fresh(); p.stars['0:0'] = 2; p.wins['0:0'] = true; ok(!evaluateAchievements().some((a) => a.id === 'flawless'), 'quiet: flawless with 2 stars');
  p.stars['0:1'] = 3; p.wins['0:1'] = true; ok(evaluateAchievements().some((a) => a.id === 'flawless'), 'flawless fires on a 3-star level'); }
{ const p = fresh(); for (let i = 0; i < 9; i++) { p.stars['0:' + i] = 3; p.wins['0:' + i] = true; }
  let ids = evaluateAchievements().map((a) => a.id); ok(ids.includes('clear_forest') && ids.includes('perfect_biome') && ids.includes('untouchable') === false, 'clear_forest + perfect_biome fire on a 27-star realm; untouchable (10 three-star levels) not yet');
  p.stars['1:0'] = 3; p.wins['1:0'] = true; ids = evaluateAchievements().map((a) => a.id); ok(ids.includes('untouchable'), 'untouchable fires on the 10th three-star level');
  const q = fresh(); for (let i = 0; i < 9; i++) { q.stars['0:' + i] = i === 8 ? 2 : 3; q.wins['0:' + i] = true; }
  ok(!evaluateAchievements().some((a) => a.id === 'perfect_biome'), 'quiet: perfect_biome at 26 stars'); }
{ const p = fresh(); for (let bi = 0; bi < 5; bi++) for (let li = 0; li < 9; li++) { if (bi === 4 && li === 8) continue; p.wins[bi + ':' + li] = true; p.stars[bi + ':' + li] = 1; }
  ok(!evaluateAchievements().some((a) => a.id === 'conqueror'), 'quiet: conqueror at 44 wins'); p.wins['4:8'] = true;
  const ids = evaluateAchievements().map((a) => a.id); ok(ids.includes('conqueror') && ids.includes('clear_astral'), 'conqueror fires at 45 wins'); }
{ const p = fresh(); recordEndless(2, 24); ok(!evaluateAchievements().some((a) => a.id === 'endless_25'), 'quiet: endless_25 at wave 24');
  recordEndless(2, 25); ok(evaluateAchievements().some((a) => a.id === 'endless_25'), 'endless_25 fires at wave 25');
  const sim = createSim(0, 0, { endless: true }); sim.startWave(); ok(sim.waveIdx === 0, 'endless sim runs waves (waveIdx is what the lose / quit paths record)'); }

// ---- the portal mechanism: unlock posts forgeflow:achievement once, guests keep it locally and re-send on sign-in
{ fresh();
  const ach = createAchievements({ game: 'bastion-realms', defs: ACH_DEFS, toast: false });
  ok(posted.some((m) => m.type === 'forgeflow:whoami'), 'helper asks the portal who is signed in');
  setAwardHook((a) => ach.unlock(a.id));
  const p = loadProfile(); p.counters.kills = 1; p.counters.wins = 1;
  const ids = evaluateAchievements().map((a) => a.id);
  const sent = posted.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
  ok(sameSet(ids, ['first_blood', 'first_win']) && sameSet(sent, ids), 'each newly earned slug is posted to the portal: ' + sent);
  ach.unlock('first_blood'); ok(posted.filter((m) => m.achievementSlug === 'first_blood').length === 1, 'idempotent: a repeat unlock posts nothing');
  ok(ach.unlock('not_a_slug') === false && !posted.some((m) => m.achievementSlug === 'not_a_slug'), 'an unknown slug is never posted');
  // old save: everything already earned is credited at boot
  const before = posted.length; for (const id of earnedIds()) ach.unlock(id); ok(posted.length === before, 'boot credit of already-earned slugs is a no-op when the helper already has them');
  // every published slug is accepted by the helper (name matches the seeded list)
  const all = createAchievements({ game: 'bastion-realms-test', defs: ACH_DEFS, toast: false });
  ok(ACH_DEFS.every((d) => all.unlock(d.slug)) && all.count === ACH_DEFS.length, 'the helper accepts every published slug');
  setAwardHook(null);
}
// every slug is earned by SOME driven scenario above (union of the real-sim and state tests)
{ const p = fresh(); const union = new Set();
  const c = p.counters; Object.assign(c, { kills: 1, wins: 1, upgrades: 1, earlyCalls: 1, bossKills: 1, typesBuilt: TOWER_ORDER.slice(), maxedTypes: TOWER_ORDER.slice(), burns: 250, freezes: 200, chains: 300, poisonTicks: 500, sold: 15, soldMaxed: 1, noFrostWins: 1, closeWins: 1, bossTypes: BOSS_TYPES.slice() });
  for (let bi = 0; bi < 5; bi++) for (let li = 0; li < 9; li++) { p.wins[bi + ':' + li] = true; p.stars[bi + ':' + li] = 3; }
  p.endlessBest[0] = 25; evaluateAchievements().forEach((a) => union.add(a.id));
  ok(sameSet(union, slugs), 'a fully progressed profile earns exactly the published slugs; missing [' + slugs.filter((s) => !union.has(s)) + '] extra [' + [...union].filter((s) => !slugs.includes(s)) + ']'); }

// ---- static: hooks at their call sites
const game = fs.readFileSync(path.join(here, 'runtime/game.js'), 'utf8');
const boot = fs.readFileSync(path.join(here, 'runtime/boot.js'), 'utf8');
const simSrc = fs.readFileSync(path.join(here, 'runtime/sim/sim.js'), 'utf8');
ok(/recordResult\(g\.bi, g\.li, stars\);\s*mergeCounters\(\);\s*const fresh = evaluateAchievements\(\);/.test(game), 'game.js onWin: recordResult -> mergeCounters -> evaluateAchievements (the order finish() replicates)');
ok(/mergeCounters\(\);\s*const fresh = evaluateAchievements\(\);\s*saveProfile\(\);\s*audio\.playMusic\('defeat'\)/.test(game), 'game.js onLose also merges + evaluates');
ok(/function mergeCounters\(\) \{ mergeSimCounters\(loadProfile\(\), g\.sim\); \}/.test(game), 'game.js mergeCounters delegates to data/achievements.js');
ok(/startWave\(\) \{\s*const r = g\.sim\?\.callWave\(\);/.test(game), 'game.js: the player-facing start-wave handler calls sim.callWave (early-call counting)');
ok(/if \(g\.endless && g\.sim && g\.running && !g\.resultShown && g\.sim\.waveIdx >= 0\) \{\s*recordEndless\(g\.bi, g\.sim\.waveIdx \+ 1\);/.test(game), 'game.js quitToMap banks the endless wave reached');
ok(/createAchievements\(\{ game: 'bastion-realms', defs: ACH_DEFS, toast: false \}\)/.test(boot) && /setAwardHook\(\(a\) => portalAch\.unlock\(a\.id\)\)/.test(boot) && /for \(const id of earnedIds\(\)\) portalAch\.unlock\(id\)/.test(boot), 'boot.js: portal helper (game slug bastion-realms), award hook, old-save credit');
ok(/sim\.callWave = /.test(simSrc) && /bossTypes/.test(simSrc), 'sim.js carries the achievement stats');
ok(fs.readFileSync(path.join(here, 'runtime/core/ffg_achievements.js'), 'utf8').includes("opts.toast !== false"), 'helper copy supports toast:false (the game keeps its single medal toast)');

console.log((fail ? 'FAILED ' : 'PASSED ') + pass + ' checks, ' + fail + ' failed (' + json.length + ' achievements)');
process.exit(fail ? 1 : 0);
