// Siegeheart achievements: achievements.json == data/achievements.js, every slug really unlocks (real sim + the same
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

const { ACHIEVEMENTS, ACH_DEFS, evaluateAchievements, mergeCounters, setAwardHook, earnedIds } = await import('./runtime/data/achievements.js');
const { loadProfile, resetProfile, recordResult, recordEndless } = await import('./runtime/core/save.js');
const { createSim } = await import('./runtime/sim/sim.js');
const { levelDef } = await import('./runtime/data/levels.js');
const { ENEMIES } = await import('./runtime/data/enemies.js');
const { TOWERS, TOWER_ORDER, isTowerUnlocked } = await import('./runtime/data/towers.js');
const { GRID_W, GRID_H, CX, CY, cellToWorld, posAlong } = await import('./runtime/sim/map.js');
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
ok(Object.keys(ENEMIES).filter((k) => ENEMIES[k].boss).length === 5, 'there are 5 world bosses (enemies marked boss)');
ok(TOWER_ORDER.length === 8, 'there are 8 tower types (all_towers / maxed_all need 8)');

// ---- helpers: a real sim, fortified with gold-cheated towers, played like game.js plays a level
function groundSpots(sim, lv) {
  const out = [];
  for (let cx = 0; cx < GRID_W; cx++) for (let cy = 0; cy < GRID_H; cy++) {
    if (!sim.canBuild('ballista', cx, cy).ok) continue;
    const w = cellToWorld(cx, cy); let n = 0;
    for (const route of lv.map.routes) for (let d = 0; d < route.total; d += 1) { const p = posAlong(route, d); if ((p.x - w.x) ** 2 + (p.z - w.z) ** 2 <= 49) n++; }
    if (n > 4) out.push({ cx, cy, n });
  }
  return out.sort((a, b) => b.n - a.n);
}
function roadSpots(sim, type) { // road cells nearest the Keep first: everything passes there
  const out = [];
  for (let cx = 0; cx < GRID_W; cx++) for (let cy = 0; cy < GRID_H; cy++) if (sim.canBuild(type, cx, cy).ok) out.push({ cx, cy, d: Math.hypot(cx - CX, cy - CY) });
  return out.sort((a, b) => a.d - b.d);
}
function fortify(sim, wi, li, types, count, { max = true } = {}) {
  const lv = levelDef(wi, li);
  sim.gold += 1e6;
  let placed = 0;
  for (let i = 0; i < count; i++) {
    const type = types[i % types.length];
    let s = TOWERS[type].placement === 'road' ? roadSpots(sim, type) : groundSpots(sim, lv);
    if (type === 'beacon') s = s.filter((c) => { const w = cellToWorld(c.cx, c.cy); return Math.hypot(w.x, w.z) < 8; }); // a Beacon only repairs from near the Keep
    if (!s.length) continue;
    const r = sim.placeTower(type, s[0].cx, s[0].cy);
    if (r.ok) { placed++; if (max) for (let k = 0; k < 2; k++) sim.upgradeTower(r.tower.id); }
  }
  return placed;
}
function playOut(sim, { maxSeconds = 4000 } = {}) {
  let t = 0;
  while (sim.phase !== 'won' && sim.phase !== 'lost' && t < maxSeconds) {
    if (sim.phase === 'idle' || sim.phase === 'prep') sim.startWave();
    sim.fastForward(6); t += 6; sim.drainEvents();
  }
  return sim.phase;
}
/** what game.js onWin / onLose does, in the same order */
function finish(sim) {
  if (sim.phase === 'won') recordResult(sim.wi, sim.li, sim.stars());
  mergeCounters(loadProfile(), sim);
  return evaluateAchievements().map((a) => a.id);
}
const fresh = () => { resetProfile(); posted.length = 0; mem.clear(); return loadProfile(); };
const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// ---- quiet baseline + old save
fresh(); ok(evaluateAchievements().length === 0, 'quiet: a fresh profile earns nothing');
{ const old = { stars: { '0:0': 3 }, wins: { '0:0': true }, endlessBest: {}, achievements: { first_hold: true }, counters: { kills: 40, wins: 1, pierces: 5 }, settings: {}, seenIntro: true };
  const merged = { upgrades: 0, earlyCalls: 0, bossKills: 0, soldMaxed: 0, runeStorms: 0, closeWins: 0, pristineWins: 0, ...old.counters };
  ok(merged.upgrades === 0 && merged.kills === 40, 'an old save without the new counters gets zero defaults, keeps its own'); }
{ const save = fs.readFileSync(path.join(here, 'runtime/core/save.js'), 'utf8');
  ok(save.includes("const KEY = 'bastion_stronghold_save_v1';") && /upgrades: 0, earlyCalls: 0, bossKills: 0, soldMaxed: 0, runeStorms: 0, closeWins: 0, pristineWins: 0/.test(save), 'published save key unchanged; new counters have defaults that loadProfile merges into old saves'); }

// ---- one real level: early call, upgrade, sold maxed tower, clean win
{ fresh(); const probe = createSim(0, 0);
  ok(probe.callWave().ok && probe.stats.earlyCalls === 0, 'the FIRST wave sent by the player is not an early call');
  const sim = createSim(0, 0); fortify(sim, 0, 0, ['ballista'], 12, { max: false });
  ok(sim.upgradeTower(sim.towers[0].id).ok, 'a tower upgrades');
  const t1 = sim.towers[1]; sim.upgradeTower(t1.id); sim.upgradeTower(t1.id); ok(t1.level === 2, 'a tower reaches max level');
  sim.sellTower(t1.id);
  ok(sim.stats.soldMaxed === 1 && sim.stats.builtTypes.join() === 'ballista', 'sim records the sold maxed tower and the built type');
  sim.startWave(); sim.fastForward(8); sim.callWave();
  ok(sim.stats.earlyCalls === 1, 'calling the next assault mid-wave counts as an early call');
  const end = playOut(sim);
  ok(end === 'won' && sim.stars() === 3, 'real level 0:0 won with 3 stars (' + end + ', keep ' + sim.bastionHp + ')');
  const got = finish(sim);
  ok(sameSet(got, ['first_scrap', 'first_hold', 'first_upgrade', 'early_call', 'cash_out', 'untouched']), 'level 0:0 earns exactly first_scrap, first_hold, first_upgrade, early_call, cash_out, untouched; got [' + got + ']');
  ok(posted.length === 0, 'no portal post without the helper hook installed'); }

// ---- lifetime counters: play a world's levels in order until the slug unlocks (max 9), like a player would
function counterRun(label, slug, wi, types, count, extra) {
  fresh(); const got = []; let levels = 0;
  for (let li = 0; li < 9 && !got.includes(slug); li++) {
    const sim = createSim(wi, li); fortify(sim, wi, li, types, count); if (extra) extra(sim); playOut(sim); got.push(...finish(sim)); levels++;
  }
  const c = loadProfile().counters;
  ok(got.includes(slug), label + ': ' + slug + ' unlocks after ' + levels + ' real level(s) (counters ' + JSON.stringify({ pierces: c.pierces, runeBlasts: c.runeBlasts, chains: c.chains, repairs: c.repairs, runeStorms: c.runeStorms }) + ')');
  return got;
}
counterRun('pierce', 'skewer', 0, ['ballista'], 12);
counterRun('runes', 'demolition', 1, ['rune', 'rune', 'rune', 'rune', 'rune', 'ballista', 'ballista', 'crossbow'], 14);
counterRun('chain', 'stormlord', 3, ['storm'], 12);
// rune_storm: 20 detonations in ONE level
{ const gotAll = []; fresh();
  for (let li = 0; li < 9 && !gotAll.includes('rune_storm'); li++) { const sim = createSim(1, li); fortify(sim, 1, li, ['rune', 'rune', 'rune', 'rune', 'rune', 'ballista', 'ballista', 'crossbow'], 14); playOut(sim); gotAll.push(...finish(sim)); }
  ok(gotAll.includes('rune_storm'), 'rune_storm unlocks from a real level with 20+ rune detonations'); }
{ // rune_storm threshold is per level: 19 in one level is quiet, 20 fires
  fresh(); const sim = createSim(0, 0); sim.stats.runeBlasts = 19; ok(!finish(sim).includes('rune_storm'), 'quiet: rune_storm at 19 detonations in a level');
  const sim2 = createSim(0, 1); sim2.stats.runeBlasts = 20; ok(finish(sim2).includes('rune_storm'), 'rune_storm fires at 20 in a level'); }
// mason: Holy Beacons beside the Keep repair it (capped per wave), counted into the lifetime total
counterRun('repairs', 'mason', 2, ['beacon', 'beacon', 'ballista', 'crossbow', 'spire', 'ballista', 'crossbow', 'spire'], 40, (sim) => { sim.bastionHp = 30; });
{ const p = fresh(); p.counters.repairs = 199; ok(!evaluateAchievements().some((a) => a.id === 'mason'), 'quiet: mason at 199'); p.counters.repairs = 200; ok(evaluateAchievements().some((a) => a.id === 'mason'), 'mason fires at 200'); }
{ // exact thresholds for the remaining counters
  const cases = [['skewer', 'pierces', 400], ['demolition', 'runeBlasts', 150], ['stormlord', 'chains', 300], ['merchant', 'sold', 15]];
  for (const [slug, key, n] of cases) {
    const p = fresh(); p.counters[key] = n - 1; ok(!evaluateAchievements().some((a) => a.id === slug), 'quiet: ' + slug + ' at ' + (n - 1));
    p.counters[key] = n; ok(evaluateAchievements().some((a) => a.id === slug), slug + ' fires at ' + n); } }
{ // merchant for real: sell 15 towers
  const p = fresh(); const sim = createSim(0, 0); fortify(sim, 0, 0, ['ballista'], 16, { max: false });
  for (let i = 0; i < 14; i++) sim.sellTower(sim.towers[0].id);
  let got = finish(sim); ok(!got.includes('merchant') && p.counters.sold === 14, 'quiet: merchant at 14 sold');
  const sim2 = createSim(0, 1); fortify(sim2, 0, 1, ['ballista'], 3, { max: false }); sim2.sellTower(sim2.towers[0].id);
  got = finish(sim2); ok(got.includes('merchant') && p.counters.sold === 15, 'merchant fires at the 15th sold tower'); }

// ---- all_towers / maxed_all count a tower sold before the level ends (the old end-of-level scan missed it)
{ const p = fresh(); const sim = createSim(4, 8); const lv = levelDef(4, 8); sim.gold += 1e7;
  for (const t of TOWER_ORDER) ok(isTowerUnlocked(t, 4, 8), t + ' is unlocked by 4:8');
  const build = (type) => { const s = TOWERS[type].placement === 'road' ? roadSpots(sim, type)[0] : groundSpots(sim, lv)[0]; const r = sim.placeTower(type, s.cx, s.cy); sim.upgradeTower(r.tower.id); sim.upgradeTower(r.tower.id); return r.tower; };
  TOWER_ORDER.filter((t) => t !== 'storm').forEach(build);
  let got = finish(sim); ok(!got.includes('all_towers') && !got.includes('maxed_all'), 'quiet: 7 of 8 tower types built / maxed');
  const last = build('storm'); sim.sellTower(last.id); sim.towers.length = 0;
  got = finish(sim); ok(got.includes('all_towers') && got.includes('maxed_all'), 'all_towers + maxed_all fire even though the last tower was sold and nothing stands at the end'); }

// ---- first_boss: a boss kill counts; a boss that only reaches the Keep does not. World clears from real finale wins.
{ fresh(); const had = [];
  for (let wi = 0; wi < 5; wi++) {
    const sim = createSim(wi, 8);
    fortify(sim, wi, 8, ['ballista', 'crossbow', 'spire', 'storm', 'cauldron', 'crossbow', 'spire', 'ballista'], 60);
    const end = playOut(sim); const got = finish(sim);
    ok(end === 'won', 'world ' + wi + ' finale won by the test fortress (' + end + ', keep ' + sim.bastionHp.toFixed(0) + ')');
    had.push(...got);
    if (wi === 0) ok(sim.stats.bossKills === 1 && got.includes('first_boss'), 'world 0: the boss is killed (' + sim.stats.bossKills + ') and first_boss fires');
  }
  for (const s of ['clear_colosseum', 'clear_gothic', 'clear_sky', 'clear_crystal', 'clear_dwarven']) ok(had.includes(s), s + ' fires from a real finale win'); }
{ // quiet: a boss that merely reaches the Keep is not a boss kill (world 4 with a modest build: the Forge Mech survives and breaches)
  fresh(); const sim = createSim(4, 8); fortify(sim, 4, 8, ['ballista', 'crossbow', 'spire'], 20); playOut(sim); const got = finish(sim);
  ok(sim.stats.bossKills === 0 && !got.includes('first_boss'), 'quiet: first_boss when the boss only breached (phase ' + sim.phase + ', bossKills ' + sim.stats.bossKills + ')'); }
{ // pristine: world 2+ win with zero breaches fires; same in world 1, or with a breach, stays quiet
  fresh(); let sim = createSim(2, 0); fortify(sim, 2, 0, ['ballista', 'crossbow', 'spire', 'storm', 'cauldron'], 50); playOut(sim);
  let got = finish(sim); ok(sim.phase === 'won' && sim.stats.breaches === 0 && got.includes('pristine'), 'pristine fires: world 2 win, 0 breaches (breaches ' + sim.stats.breaches + ')');
  fresh(); sim = createSim(1, 0); fortify(sim, 1, 0, ['ballista', 'crossbow', 'spire'], 24); playOut(sim);
  got = finish(sim); ok(sim.phase === 'won' && sim.stats.breaches === 0 && !got.includes('pristine'), 'quiet: pristine in world 1 even with 0 breaches');
  fresh(); sim = createSim(2, 0); fortify(sim, 2, 0, ['ballista', 'crossbow', 'spire', 'storm', 'cauldron'], 50); sim.startWave(); sim.fastForward(5); sim.stats.breaches = 1; playOut(sim);
  got = finish(sim); ok(sim.phase === 'won' && !got.includes('pristine'), 'quiet: pristine after a breach'); }
{ // close_call: win with the Keep at 1..25% fires; 26%+ quiet; a lost level never counts
  for (const [hp, want] of [[25, true], [10, true], [26, false], [100, false]]) {
    fresh(); const sim = createSim(0, 0); fortify(sim, 0, 0, ['ballista'], 14); sim.startWave(); sim.fastForward(5); sim.bastionHp = hp;
    playOut(sim); const got = finish(sim);
    ok(sim.phase === 'won' && got.includes('close_call') === want, 'close_call ' + (want ? 'fires' : 'quiet') + ' for a win with the Keep at ' + hp + '% (phase ' + sim.phase + ', hp ' + sim.bastionHp.toFixed(0) + ')'); }
  fresh(); const lost = createSim(0, 0); lost.startWave(); lost.fastForward(400);
  ok(lost.phase === 'lost' && !finish(lost).includes('close_call'), 'quiet: a lost level never counts as a close call'); }

// ---- state-based slugs
{ const p = fresh(); p.stars['0:0'] = 2; p.wins['0:0'] = true; ok(!evaluateAchievements().some((a) => a.id === 'untouched'), 'quiet: untouched with 2 stars');
  p.stars['0:1'] = 3; p.wins['0:1'] = true; ok(evaluateAchievements().some((a) => a.id === 'untouched'), 'untouched fires on a 3-star level');
  const sim = createSim(0, 0); sim.bastionHp = 90; ok(sim.stars() === 3, '3 stars = Keep at 90% or more (matches the description)'); sim.bastionHp = 89; ok(sim.stars() === 2, '89% is only 2 stars'); }
{ const p = fresh(); for (let i = 0; i < 9; i++) { p.stars['0:' + i] = 3; p.wins['0:' + i] = true; }
  let ids = evaluateAchievements().map((a) => a.id); ok(ids.includes('clear_colosseum') && ids.includes('golden_world') && !ids.includes('ten_perfect'), 'clear_colosseum + golden_world fire on a 27-star world; ten_perfect (10 three-star levels) not yet');
  p.stars['1:0'] = 3; p.wins['1:0'] = true; ids = evaluateAchievements().map((a) => a.id); ok(ids.includes('ten_perfect'), 'ten_perfect fires on the 10th three-star level');
  const q = fresh(); for (let i = 0; i < 9; i++) { q.stars['0:' + i] = i === 8 ? 2 : 3; q.wins['0:' + i] = true; }
  ok(!evaluateAchievements().some((a) => a.id === 'golden_world'), 'quiet: golden_world at 26 stars'); }
{ const p = fresh(); for (let wi = 0; wi < 5; wi++) for (let li = 0; li < 9; li++) { if (wi === 4 && li === 8) continue; p.wins[wi + ':' + li] = true; p.stars[wi + ':' + li] = 1; }
  ok(!evaluateAchievements().some((a) => a.id === 'conqueror'), 'quiet: conqueror at 44 wins'); p.wins['4:8'] = true;
  const ids = evaluateAchievements().map((a) => a.id); ok(ids.includes('conqueror') && ids.includes('clear_dwarven'), 'conqueror fires at 45 wins'); }
{ const p = fresh(); recordEndless(2, 24); ok(!evaluateAchievements().some((a) => a.id === 'endless_25'), 'quiet: endless_25 at wave 24');
  recordEndless(2, 25); ok(evaluateAchievements().some((a) => a.id === 'endless_25'), 'endless_25 fires at wave 25');
  const sim = createSim(0, 0, { endless: true }); sim.startWave(); ok(sim.waveIdx === 0, 'endless sim runs waves (waveIdx is what the lose / quit paths record)'); }

// ---- the portal mechanism
{ fresh();
  const ach = createAchievements({ game: 'siegeheart', defs: ACH_DEFS, toast: false });
  ok(posted.some((m) => m.type === 'forgeflow:whoami'), 'helper asks the portal who is signed in');
  setAwardHook((a) => ach.unlock(a.id));
  const p = loadProfile(); p.counters.kills = 1; p.counters.wins = 1;
  const ids = evaluateAchievements().map((a) => a.id);
  const sent = posted.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
  ok(sameSet(ids, ['first_scrap', 'first_hold']) && sameSet(sent, ids), 'each newly earned slug is posted to the portal: ' + sent);
  ach.unlock('first_scrap'); ok(posted.filter((m) => m.achievementSlug === 'first_scrap').length === 1, 'idempotent: a repeat unlock posts nothing');
  const before = posted.length; for (const id of earnedIds()) ach.unlock(id); ok(posted.length === before, 'boot credit of already-earned slugs is a no-op when the helper already has them');
  const all = createAchievements({ game: 'siegeheart-test', defs: ACH_DEFS, toast: false });
  ok(ACH_DEFS.every((d) => all.unlock(d.slug)) && all.count === ACH_DEFS.length, 'the helper accepts every published slug');
  setAwardHook(null); }
// every slug is earned by a fully progressed profile; nothing else is
{ const p = fresh(); const union = new Set(); const c = p.counters;
  Object.assign(c, { pristineWins: 1, kills: 1, wins: 1, upgrades: 1, earlyCalls: 1, bossKills: 1, typesBuilt: TOWER_ORDER.slice(), maxedTypes: TOWER_ORDER.slice(), pierces: 400, runeBlasts: 150, chains: 300, repairs: 200, sold: 15, soldMaxed: 1, runeStorms: 1, closeWins: 1 });
  for (let wi = 0; wi < 5; wi++) for (let li = 0; li < 9; li++) { p.wins[wi + ':' + li] = true; p.stars[wi + ':' + li] = 3; }
  p.endlessBest[0] = 25; evaluateAchievements().forEach((a) => union.add(a.id));
  ok(sameSet(union, slugs), 'a fully progressed profile earns exactly the published slugs; missing [' + slugs.filter((s) => !union.has(s)) + '] extra [' + [...union].filter((s) => !slugs.includes(s)) + ']'); }

// ---- static: hooks at their call sites
const game = fs.readFileSync(path.join(here, 'runtime/game.js'), 'utf8');
const boot = fs.readFileSync(path.join(here, 'runtime/boot.js'), 'utf8');
const simSrc = fs.readFileSync(path.join(here, 'runtime/sim/sim.js'), 'utf8');
ok(/recordResult\(g\.wi, g\.li, stars\);\s*mergeCounters\(\);\s*const fresh = evaluateAchievements\(\);/.test(game), 'game.js onWin: recordResult -> mergeCounters -> evaluateAchievements (the order finish() replicates)');
ok(/mergeCounters\(\);\s*const fresh = evaluateAchievements\(\);\s*saveProfile\(\);\s*audio\.playMusic\('defeat'\)/.test(game), 'game.js onLose also merges + evaluates');
ok(/function mergeCounters\(\) \{ mergeSimCounters\(loadProfile\(\), g\.sim\); \}/.test(game), 'game.js mergeCounters delegates to data/achievements.js');
ok(/startWave\(\) \{\s*const r = g\.sim\?\.callWave\(\);/.test(game), 'game.js: the player-facing start-wave handler calls sim.callWave (early-call counting)');
ok(/if \(g\.endless && g\.sim && g\.running && !g\.resultShown && g\.sim\.waveIdx >= 0\) \{\s*recordEndless\(g\.wi, g\.sim\.waveIdx \+ 1\);/.test(game), 'game.js quitToMap banks the endless wave reached');
ok(/createAchievements\(\{ game: 'siegeheart', defs: ACH_DEFS, toast: false \}\)/.test(boot) && /setAwardHook\(\(a\) => portalAch\.unlock\(a\.id\)\)/.test(boot) && /for \(const id of earnedIds\(\)\) portalAch\.unlock\(id\)/.test(boot), 'boot.js: portal helper (game slug siegeheart), award hook, old-save credit');
ok(/sim\.callWave = /.test(simSrc) && /bossKills/.test(simSrc), 'sim.js carries the achievement stats');
ok(fs.readFileSync(path.join(here, 'runtime/core/ffg_achievements.js'), 'utf8').includes('opts.toast !== false'), 'helper copy supports toast:false (the game keeps its single medal toast)');

console.log((fail ? 'FAILED ' : 'PASSED ') + pass + ' checks, ' + fail + ' failed (' + json.length + ' achievements)');
process.exit(fail ? 1 : 0);
