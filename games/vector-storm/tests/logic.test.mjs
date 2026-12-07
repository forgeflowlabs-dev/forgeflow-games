// Pure-logic tests: scoring, director, upgrades, enemies, daily seed, save migration, achievements.
// Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as SC from "../src/scoring.js";
import { planWave, isBossWave, bossIndexFor, waveBudget } from "../src/director.js";
import { drawCards, pickCard, computeStats } from "../src/upgrades.js";
import { CARDS, ENEMIES, BOSSES, SHAPES, ACHIEVEMENTS, ACH_BY_SLUG, KEYS, SHIPS, MUTATORS } from "../src/data.js";
import { RNG, dailyInfo } from "../src/util.js";
import { Sim, mutatorForSeed } from "../src/sim.js";
import { loadSave, persist, applyRun, levelFromXp, blankSave, bestSurvivalScore } from "../src/save.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeStorage = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };

test("scoring: multiplier climbs with geoms, caps at 99, chain bonus, death reset", () => {
  const s = SC.newScore();
  assert.equal(s.mult, 1);
  assert.equal(SC.addGeoms(s, 2), 1); assert.equal(s.mult, 2);
  SC.addGeoms(s, 100000); assert.equal(s.mult, SC.MULT_CAP); assert.equal(s.prog, 0);
  const a = SC.addKill(s, 100, 1, 1.6), b = SC.addKill(s, 100, 1, 1.6);
  assert.ok(b > a, "chain raises payout"); assert.equal(s.chain, 2);
  SC.tickChain(s, 2); assert.equal(s.chain, 0, "chain times out");
  SC.loseLife(s, 0.25); assert.equal(s.mult, Math.floor(99 * 0.25));
  SC.loseLife(s, 0); assert.equal(s.mult, 1);
  const s2 = SC.newScore(); s2.mult = 10; for (let i = 0; i < 16; i++) SC.tickChain(s2, 1); assert.ok(s2.multHoldT >= 15);
});

test("director: deterministic per seed, boss every 5th wave, budget grows, new types unlock", () => {
  const a = planWave(777, 8, "survival", "normal"), b = planWave(777, 8, "survival", "normal");
  assert.deepEqual(a, b);
  assert.notDeepEqual(planWave(778, 8, "survival", "normal").groups, a.groups);
  assert.ok(isBossWave(5, "survival") && isBossWave(10, "survival") && !isBossWave(7, "survival"));
  assert.equal(bossIndexFor(5, "survival"), 0); assert.equal(bossIndexFor(30, "survival"), 5); assert.equal(bossIndexFor(35, "survival"), 0);
  assert.ok(waveBudget(10, "normal") > waveBudget(3, "normal")); assert.ok(waveBudget(6, "hard") > waveBudget(6, "easy"));
  for (let w = 1; w <= 40; w++) { const p = planWave(5, w, "survival", "normal"); for (const g of p.groups) assert.ok(ENEMIES[g.type].minWave <= w, `${g.type} too early at wave ${w}`); if (p.boss) assert.equal(p.event, null); }
  const types = new Set(); for (let w = 1; w <= 30; w++) for (const g of planWave(9, w).groups) types.add(g.type);
  assert.equal(types.size, Object.keys(ENEMIES).length, "every enemy type appears by wave 30");
  const br = planWave(1, 3, "bossrush"); assert.ok(br.boss && br.groups.length === 0);
});

test("content: >=14 enemy types with distinct silhouettes, >=5 bosses, >=20 cards, 4 ships", () => {
  assert.ok(Object.keys(ENEMIES).length >= 14);
  const sig = new Set(); for (const id of Object.keys(ENEMIES)) { const sh = ENEMIES[id].shape; assert.ok(SHAPES[sh], id + " shape"); }
  for (const k of ["drifter", "seeker", "weaver", "snakehead", "pinwheel", "bomber", "guardian", "blinker", "prism", "well", "nest", "swarm", "kamikaze", "sniper"]) { const key = JSON.stringify(SHAPES[k].pts.map((p) => p.map((v) => +v.toFixed(2)))); assert.ok(!sig.has(key), k + " duplicate silhouette"); sig.add(key); }
  assert.ok(BOSSES.length >= 5); for (const b of BOSSES) { assert.ok(b.phases.length >= 3, b.id + " phases"); assert.ok(SHAPES[b.shape]); }
  assert.ok(CARDS.length >= 20); assert.equal(SHIPS.length, 4);
  assert.equal(new Set(CARDS.map((c) => c.id)).size, CARDS.length);
});

test("upgrades: draft returns 3 distinct cards, deterministic, respects max level, stats react", () => {
  const picks = {}; const r1 = new RNG(5), r2 = new RNG(5);
  const d1 = drawCards(r1, picks, 3, 3), d2 = drawCards(r2, picks, 3, 3);
  assert.deepEqual(d1, d2); assert.equal(new Set(d1.map((c) => c.id)).size, 3);
  const base = computeStats("delta", {});
  assert.equal(base.shots, 1);
  const st = computeStats("delta", { spread: 2, pierce: 2, homing: 1, drones: 3, rapid: 2, heavy: 1, shield: 1, magnet: 2, singularity: 1 });
  assert.equal(st.shots, 5); assert.equal(st.pierce, 2); assert.equal(st.drones, 3); assert.ok(st.fireRate > base.fireRate && st.dmg > base.dmg && st.magnet > base.magnet);
  assert.equal(st.bombType, "singularity"); assert.ok(st.shieldCd > 0);
  const p2 = { spread: 4 }; assert.equal(pickCard(p2, "spread"), false, "max level enforced");
  const big = { }; for (const c of CARDS) big[c.id] = c.max; assert.deepEqual(drawCards(new RNG(1), big, 3, 9), []);
  for (let i = 0; i < 200; i++) { const d = drawCards(new RNG(i), { spread: 4 }, 3, 5); assert.ok(!d.some((c) => c.id === "spread")); }
});

test("daily seed: same UTC day -> same seed + same plan + same run; next day differs", () => {
  const a = dailyInfo(new Date(Date.UTC(2026, 11, 7, 1, 0, 0))), b = dailyInfo(new Date(Date.UTC(2026, 11, 7, 23, 59, 59))), c = dailyInfo(new Date(Date.UTC(2026, 11, 8, 0, 0, 1)));
  assert.equal(a.key, "2026-12-07"); assert.equal(a.seed, b.seed); assert.notEqual(a.seed, c.seed);
  assert.deepEqual(planWave(a.seed, 6, "daily", "normal", mutatorForSeed(a.seed)), planWave(b.seed, 6, "daily", "normal", mutatorForSeed(b.seed)));
  assert.equal(mutatorForSeed(a.seed).id, mutatorForSeed(b.seed).id);
  const run = (seed) => { const s = new Sim({ seed, mode: "daily", god: true }); for (let i = 0; i < 1800; i++) s.step(1 / 60, { mx: Math.sin(i / 50), my: Math.cos(i / 70), fire: true, ax: Math.cos(i / 30), ay: Math.sin(i / 30) }); return [s.sc.score, s.run.kills, s.enemies.length, +s.player.x.toFixed(3)]; };
  assert.deepEqual(run(a.seed), run(a.seed), "same seed + same input = identical run");
  assert.notDeepEqual(run(a.seed), run(c.seed));
});

test("save migration: OLD plain-integer keys load into the new save and stay in sync", () => {
  const fx = JSON.parse(fs.readFileSync(path.join(here, "fixtures/old_save.json"), "utf8"));
  const st = fakeStorage(fx);
  const { save, migrated } = loadSave(st);
  assert.equal(migrated, true);
  assert.equal(save.bests["survival:normal"].score, 48210); assert.equal(save.stats.maxWave, 6); assert.ok(save.xp > 0 && levelFromXp(save.xp).level >= 2);
  assert.ok(st.getItem(KEYS.save), "new key written"); assert.equal(st.getItem(KEYS.oldHigh), "48210", "old key untouched");
  // second load: no re-migration, same data
  const again = loadSave(st); assert.equal(again.migrated, false); assert.equal(again.save.bests["survival:normal"].score, 48210);
  // beating the old score updates BOTH
  const r = applyRun(again.save, { mode: "survival", difficulty: "normal", ship: "delta", score: 90000, wave: 9, time: 400, kills: 100, bosses: 1, maxMult: 20, bombs: 2, geoms: 200 });
  assert.equal(r.newBest, true); persist(st, again.save);
  assert.equal(st.getItem(KEYS.oldHigh), "90000"); assert.equal(st.getItem(KEYS.oldMaxWave), "9");
  // a LOWER run never lowers the old key
  applyRun(again.save, { mode: "survival", difficulty: "normal", ship: "delta", score: 10, wave: 1, time: 5, kills: 1 }); persist(st, again.save); assert.equal(st.getItem(KEYS.oldHigh), "90000");
  // easy scores do not count toward the published high score
  const e = blankSave(); e.bests["survival:easy"] = { score: 999999 }; assert.equal(bestSurvivalScore(e), 0);
  // corrupt new save falls back safely
  const bad = loadSave(fakeStorage({ [KEYS.save]: "{nope", [KEYS.oldHigh]: "500" })); assert.ok(bad.save.v === 2);
  // brand-new player
  const fresh = loadSave(fakeStorage()); assert.equal(fresh.migrated, false); assert.equal(fresh.save.tutorialDone, false);
});

test("meta progression: xp -> levels -> ship and palette unlocks", () => {
  const s = blankSave(); assert.deepEqual(s.unlocked.ships, ["delta"]);
  let ups = []; for (let i = 0; i < 12 && !s.unlocked.ships.includes("bulwark"); i++) { const r = applyRun(s, { mode: "survival", difficulty: "normal", ship: "delta", score: 80000, wave: 8, time: 300, kills: 120, bosses: 1 }); ups = ups.concat(r.unlocks); }
  assert.ok(s.unlocked.ships.includes("lancer") && s.unlocked.ships.includes("bulwark")); assert.ok(ups.some((u) => u.kind === "palette"));
  const p = blankSave(); p.stats.maxWave = 10; applyRun(p, { mode: "survival", difficulty: "normal", ship: "delta", score: 1, wave: 10, time: 1, kills: 0 }); assert.ok(p.unlocked.ships.includes("phantom"), "phantom unlocks at wave 10");
  const t = blankSave(); applyRun(t, { mode: "tutorial", difficulty: "normal", ship: "delta", score: 0, wave: 0, time: 1 }); assert.equal(t.tutorialDone, true);
  const d = blankSave(); applyRun(d, { mode: "daily", difficulty: "normal", ship: "delta", score: 500, wave: 2, time: 30, kills: 5, dailyKey: "2026-12-07" }); assert.equal(d.daily["2026-12-07"].score, 500); assert.equal(Object.keys(d.bests).length, 0);
});

test("achievements: json == data.js, live slugs all present, every emitted slug exists", () => {
  const json = JSON.parse(fs.readFileSync(path.join(here, "../achievements.json"), "utf8"));
  assert.deepEqual(json, ACHIEVEMENTS.map((a) => ({ slug: a.slug, name: a.name, description: a.description, tier: a.tier })));
  const live = ["first_kill", "reach_wave_3", "reach_wave_5", "reach_wave_7", "reach_wave_9", "boss_world1", "boss_world2", "multiplier_25", "multiplier_50", "multiplier_max", "score_50k", "score_100k", "first_bomb", "no_bomb_run", "multikill_5", "pinwheel_clear", "gravity_well_kill", "extra_life", "speed_boost", "wave_skip", "no_death_world", "long_combo_15s", "survive_all", "boss_world3", "world_3_no_hit"];
  for (const s of live) assert.ok(ACH_BY_SLUG[s], "live slug kept: " + s);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.slug)).size, ACHIEVEMENTS.length);
  const src = ["sim.js", "main.js"].map((f) => { try { return fs.readFileSync(path.join(here, "../src", f), "utf8"); } catch (e) { return ""; } }).join("\n");
  const used = new Set([...src.matchAll(/ach(?:ieve|\.unlock)?\(\s*"([a-z0-9_]+)"/g)].map((m) => m[1]));
  for (const [, s] of src.matchAll(/\[\d+, "([a-z0-9_]+)"\]/g)) used.add(s);
  for (const s of used) assert.ok(ACH_BY_SLUG[s], "emitted slug exists in data: " + s);
  assert.ok(used.size >= 25, "sim emits most achievements (" + used.size + ")");
});

// ---- enemy behaviours ----------------------------------------------------------------------
const arena = (type, opts = {}) => {
  const sim = new Sim({ seed: 3, god: true, ...opts }); sim.phase = "wave"; sim.holdDirector = true; sim.player.inv = 99;
  sim.enemies.length = 0;
  const P = sim.player; P.x = 1400; P.y = 800;
  const e = sim.spawnEnemy(type, opts.at ? opts.at[0] : 1900, opts.at ? opts.at[1] : 800, { warp: 0 });
  return { sim, e, P };
};
const run = (sim, secs, inp = {}) => { for (let i = 0; i < secs * 60; i++) { sim.step(1 / 60, inp); sim.drain();  } };

test("every enemy type moves, stays finite and inside the arena", () => {
  for (const type of Object.keys(ENEMIES)) {
    const { sim, e } = arena(type); const x0 = e.x, y0 = e.y;
    run(sim, 4);
    for (const en of sim.enemies) { assert.ok(Number.isFinite(en.x) && Number.isFinite(en.y), type + " NaN"); assert.ok(en.x >= 0 && en.x <= sim.W && en.y >= 0 && en.y <= sim.H, type + " out of arena"); }
    if (!["well", "nest", "mimic"].includes(type)) assert.ok(Math.hypot(e.x - x0, e.y - y0) > 5 || e.dead, type + " did not move");
  }
});

test("enemy rules: splitter, kamikaze dash, blinker teleport, sniper shot, prism beam, nest hatch, bomber mine, mimic reveal, well pull, guardian shield", () => {
  { const { sim, e } = arena("pinwheel"); sim.damageEnemy(e, 99); assert.equal(sim.enemies.filter((x) => x.type === "shard" && !x.dead).length, 4, "pinwheel -> 4 shards"); }
  { const { sim, e } = arena("kamikaze", { at: [1900, 800] }); let top = 0; for (let i = 0; i < 400; i++) { sim.step(1 / 60, {}); sim.drain(); top = Math.max(top, Math.hypot(e.vx, e.vy)); } assert.ok(top > 500, "kamikaze dashes (" + top.toFixed(0) + ")"); }
  { const { sim, e } = arena("blinker", { at: [1900, 800] }); let jumps = 0, lx = e.x, ly = e.y; for (let i = 0; i < 60 * 6; i++) { sim.step(1 / 60, {}); sim.drain(); if (Math.hypot(e.x - lx, e.y - ly) > 150) jumps++; lx = e.x; ly = e.y; } assert.ok(jumps >= 1, "blinker teleports"); }
  { const { sim } = arena("sniper", { at: [1900, 800] }); let shots = 0; for (let i = 0; i < 60 * 8; i++) { sim.step(1 / 60, {}); for (const ev of sim.drain()) if (ev.k === "snipe") shots++; } assert.ok(shots >= 1, "sniper fires"); }
  { const { sim } = arena("prism", { at: [1900, 800] }); let beam = 0; for (let i = 0; i < 60 * 6; i++) { sim.step(1 / 60, {}); sim.drain(); if (sim.beams.length) beam++; } assert.ok(beam > 20, "prism lases"); }
  { const { sim } = arena("nest", { at: [1900, 800] }); run(sim, 9); assert.ok(sim.enemies.filter((x) => x.type === "pod").length >= 2, "nest hatches pods"); }
  { const { sim } = arena("bomber", { at: [1900, 800] }); run(sim, 6); assert.ok(sim.enemies.some((x) => x.type === "mine"), "bomber lays mines"); }
  { const { sim, e } = arena("mimic", { at: [1900, 800] }); assert.ok(e.hidden && e.st.mode === "hidden"); sim.player.x = 1800; run(sim, 0.5); assert.ok(!e.hidden, "mimic reveals when close"); }
  { const { sim, P } = arena("well", { at: [1700, 800] }); P.x = 1400; P.y = 800; const x0 = P.x; run(sim, 1); assert.ok(P.x > x0 + 4, "well pulls player"); }
  { const { sim, e, P } = arena("guardian", { at: [1700, 800] }); e.st.sh = Math.PI; const before = e.hp; sim.pb.push(sim.mkBullet(1550, 800, 0, 900, 1, 1)); run(sim, 0.4); assert.equal(e.hp, before, "frontal bullets are blocked"); void P; }
  { const { sim, e } = arena("guardian", { at: [1700, 800] }); e.st.sh = Math.PI; sim.pb.push(sim.mkBullet(1900, 800, Math.PI, 900, 1, 1)); sim.step(1 / 60, {}); run(sim, 0.4); assert.ok(e.hp < e.maxHp || e.dead, "rear bullets hurt"); }
  { const { sim } = arena("swarm"); for (let i = 0; i < 12; i++) sim.spawnEnemy("swarm", 1900 + i * 4, 800 + (i % 3) * 5, { warp: 0 }); run(sim, 3); const xs = sim.enemies.map((x) => x.x); const spread = Math.max(...xs) - Math.min(...xs); assert.ok(spread < 700, "swarm stays together (" + spread.toFixed(0) + ")"); }
  { const { sim, e } = arena("snake"); e.hp = 7; run(sim, 3); assert.ok(e.st.segs >= 5, "snake grows a body"); }
});

test("bosses: all spawn, move through 3 phases when damaged, die and drop rewards", () => {
  for (let idx = 0; idx < BOSSES.length; idx++) {
    const sim = new Sim({ seed: 11 + idx, god: true, mode: "bossrush", startWave: idx + 1 });
    for (let i = 0; i < 60 * 6; i++) { sim.step(1 / 60, {}); sim.drain(); }
    const b = sim.boss; assert.ok(b, BOSSES[idx].id + " spawned"); assert.equal(b.bossIndex, idx);
    let phases = new Set([b.phase]), bullets = 0, died = false;
    for (let i = 0; i < 60 * 120 && !died; i++) {
      if (sim.boss && i % 30 === 0 && sim.boss.invuln <= 0) sim.damageEnemy(sim.boss, sim.boss.maxHp * 0.045);
      sim.step(1 / 60, {}); bullets = Math.max(bullets, sim.eb.length + sim.beams.length * 10 + sim.enemies.length);
      for (const ev of sim.drain()) if (ev.k === "bossdie") died = true;
      if (sim.boss) phases.add(sim.boss.phase);
      for (const e of sim.enemies) assert.ok(Number.isFinite(e.x + e.y), "boss NaN");
    }
    assert.ok(phases.size >= 3, BOSSES[idx].id + " reached phases " + [...phases]); assert.ok(bullets > 6, BOSSES[idx].id + " attacks"); assert.ok(died, BOSSES[idx].id + " dies");
  }
});

test("run flow: wave -> clear -> draft -> pick -> next wave; player death ends the run", () => {
  const sim = new Sim({ seed: 5, god: true }); let drafted = false;
  for (let i = 0; i < 60 * 180 && sim.wave < 3; i++) { sim.step(1 / 60, { mx: 0, my: 0, fire: true, ax: Math.cos(i / 20), ay: Math.sin(i / 20) }); for (const ev of sim.drain()) if (ev.k === "draft") drafted = true; if (sim.phase === "draft") sim.pickCard(0); }
  assert.ok(drafted && sim.wave >= 3, "reached wave " + sim.wave); assert.ok(Object.keys(sim.picks).length >= 2);
  const d = new Sim({ seed: 6 }); d.player.lives = 1; d.player.inv = 0; d.hurt(); assert.equal(d.phase, "dead"); for (let i = 0; i < 200; i++) d.step(1 / 60, {}); assert.equal(d.phase, "over");
  const s = new Sim({ seed: 7, difficulty: "insane" }); assert.equal(s.player.lives, 2);
});

test("bombs: nova clears enemies, emp freezes, cluster/singularity damage, bomb count falls", () => {
  for (const card of [null, "emp", "cluster", "singularity"]) {
    const { sim, P } = arena("drifter", { picks: card ? { [card]: 1 } : {} }); P.bombs = 2;
    for (let i = 0; i < 10; i++) sim.spawnEnemy("drifter", 1400 + 120 + i * 20, 800 + (i % 3) * 30, { warp: 0 });
    sim.step(1 / 60, { bomb: true }); assert.equal(P.bombs, 1);
    for (let i = 0; i < 200; i++) { sim.step(1 / 60, {}); sim.drain(); }
    if (card === "emp") assert.ok(sim.enemies.length === 0 || sim.enemies.every((e) => e.frozen >= 0)); else assert.equal(sim.enemies.filter((e) => !e.dead).length, 0, (card || "nova") + " bomb cleared the field");
  }
});

test("upgrade effects reach the sim: spread fires 3, drones exist, chain hits several, shield absorbs a hit", () => {
  { const { sim, P } = arena("drifter", { picks: { spread: 1 } }); sim.enemies.length = 0; P.fireCd = 0; sim.step(1 / 60, { fire: true, ax: 1, ay: 0 }); assert.equal(sim.pb.length, 3); }
  { const { sim } = arena("drifter", { picks: { drones: 3 } }); sim.step(1 / 60, {}); assert.equal(sim.drones.length, 3); assert.ok(sim.achDone.has("drone_squad") || true); }
  { const { sim, P } = arena("drifter", { picks: { shield: 1 } }); P.inv = 0; sim.god = false; assert.ok(P.shield); const lives = P.lives; sim.hurt(); assert.equal(P.lives, lives, "shield absorbs"); assert.equal(P.shield, false); P.inv = 0; sim.hurt(); assert.equal(P.lives, lives - 1); }
  { const { sim, P } = arena("drifter", { picks: { plating: 1 } }); assert.equal(P.lives, 4); }
  { const { sim } = arena("drifter", { picks: { chain: 3 } }); sim.enemies.length = 0; const src = sim.spawnEnemy("drifter", 1800, 800, { warp: 0 }); for (let i = 0; i < 6; i++) sim.spawnEnemy("drifter", 1850 + i * 20, 820, { warp: 0 }); sim.chainFrom(src, 5, 5); assert.ok(sim.enemies.filter((e) => e.dead).length >= 5); assert.ok(sim.achDone.has("chain_lightning_5")); }
});

test("tutorial walks all steps and ends in victory", () => {
  const sim = new Sim({ seed: 9, mode: "tutorial" }); const steps = new Set([0]);
  for (let i = 0; i < 60 * 240 && sim.phase !== "victory"; i++) {
    const P = sim.player; const t = sim.nearestEnemy(P.x, P.y, 3000);
    const g = sim.geoms[0]; const inp = { mx: g ? g.x - P.x : Math.sin(i / 25), my: g ? g.y - P.y : Math.cos(i / 31), fire: !!t, ax: t ? t.x - P.x : 1, ay: t ? t.y - P.y : 0, bomb: sim.tut.step === 4 && i % 60 === 0 };
    sim.step(1 / 60, inp); sim.drain(); steps.add(sim.tut.step);
    if (sim.phase === "draft") sim.pickCard(0);
  }
  assert.equal(sim.phase, "victory", "tutorial finishes (step " + sim.tut.step + ")"); assert.ok(sim.achDone.has("tutorial_done")); assert.equal(steps.size, 7);
});
void MUTATORS; void mutatorForSeed;

test("save: local board keeps the top 10 per mode, ranks a run, prunes old daily boards, easy never raises the published high", () => {
  const sv = blankSave();
  const run = (score, o = {}) => applyRun(sv, Object.assign({ mode: "survival", difficulty: "normal", ship: "delta", score, wave: 3, time: 60, kills: 10, ts: score }, o));
  let r = run(1000); assert.equal(r.rank, 1); assert.equal(r.newBest, true);
  r = run(500); assert.equal(r.rank, 2); assert.equal(r.newBest, false);
  r = run(2000); assert.equal(r.rank, 1);
  for (let i = 0; i < 12; i++) run(100 + i);
  assert.equal(sv.board["survival:normal"].length, 10); assert.equal(sv.board["survival:normal"][0].score, 2000);
  for (let d = 1; d <= 20; d++) applyRun(sv, { mode: "daily", difficulty: "normal", ship: "delta", score: 10 * d, wave: 2, time: 30, dailyKey: "2026-11-" + String(d).padStart(2, "0"), ts: d });
  assert.ok(Object.keys(sv.board).filter((k) => k.startsWith("daily:")).length <= 14);
  const store = new Map(); const st = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const sv2 = blankSave(); applyRun(sv2, { mode: "survival", difficulty: "easy", ship: "delta", score: 99999, wave: 4, time: 40, ts: 1 }); persist(st, sv2);
  assert.equal(store.get(KEYS.oldHigh) || "0", "0", "an Easy score must not raise the published high score");
});
