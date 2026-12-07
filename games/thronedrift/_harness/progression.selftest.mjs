// Behavioural tests for runtime/data/progression.js — run: node _harness/progression.selftest.mjs
import assert from "node:assert/strict";
import * as P from "../runtime/data/progression.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("rng deterministic + in [0,1)", () => {
  const a = P.mulberry32(42), b = P.mulberry32(42);
  for (let i = 0; i < 100; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
});
t("daily challenge is stable per date, differs across dates, valid ids", () => {
  const d1 = P.dailyChallenge("2026-12-07"), d2 = P.dailyChallenge("2026-12-07"), d3 = P.dailyChallenge("2026-12-08");
  assert.deepEqual(d1, d2);
  assert.notDeepEqual(d1, d3);
  assert.ok(["warrior", "archer", "mage"].includes(d1.classId));
  assert.ok(d1.realm >= 0 && d1.realm < 5);
  assert.equal(new Set(d1.mutators).size, 2);
  for (const m of d1.mutators) assert.ok(P.MUTATORS[m]);
});
t("difficulty tiers are monotonic in hp/count/score", () => {
  for (let i = 1; i < P.DIFFICULTIES.length; i++) {
    assert.ok(P.DIFFICULTIES[i].hp >= P.DIFFICULTIES[i - 1].hp);
    assert.ok(P.DIFFICULTIES[i].count >= P.DIFFICULTIES[i - 1].count);
    assert.ok(P.DIFFICULTIES[i].score > P.DIFFICULTIES[i - 1].score);
  }
  assert.equal(P.diffById("nonsense").id, "knight");
});
t("elite chance: none on first wave of first level, rises with progress, capped", () => {
  const k = P.diffById("knight");
  assert.equal(P.eliteChance(1, 0, 0, k), 0);
  assert.ok(P.eliteChance(3, 2, 3, k) > P.eliteChance(1, 1, 1, k));
  assert.ok(P.eliteChance(5, 3, 7, P.diffById("mythic"), 1) <= 0.4);
});
t("relic ids unique, valid rarity, every mod key understood by computeMods", () => {
  const ids = new Set();
  for (const r of P.RELICS) { assert.ok(!ids.has(r.id)); ids.add(r.id); assert.ok(P.RARITY[r.rarity]); }
  const m = P.computeMods(Object.fromEntries(P.RELICS.map((r) => [r.id, 1])));
  for (const v of Object.values(m)) assert.ok(Number.isFinite(v));
});
t("computeMods: stacking is linear and capped at MAX_STACK", () => {
  assert.equal(P.computeMods({ emberheart: 1 }).dmg, 0.18);
  assert.ok(Math.abs(P.computeMods({ emberheart: 2 }).dmg - 0.36) < 1e-9);
  assert.ok(Math.abs(P.computeMods({ emberheart: 9 }).dmg - 0.18 * P.MAX_STACK) < 1e-9);
  assert.equal(P.computeMods({}).dmg, 0);
  assert.equal(P.computeMods({ bogus: 3 }).dmg, 0);
});
t("computeMods: crit and status chances capped", () => {
  const m = P.computeMods({ executioner: 3, tempest: 3 });
  assert.ok(m.crit <= 0.6 && m.shock <= 0.6 && m.burn <= 0.6 && m.frost <= 0.6);
  assert.equal(m.critMult, 2);
});
t("rollOffer: 3 distinct, excludes capped, deterministic with seed, luck shifts rarity", () => {
  const a = P.rollOffer(P.mulberry32(7), {}, 3), b = P.rollOffer(P.mulberry32(7), {}, 3);
  assert.deepEqual(a.map((r) => r.id), b.map((r) => r.id));
  assert.equal(new Set(a.map((r) => r.id)).size, 3);
  const capped = Object.fromEntries(P.RELICS.slice(0, 15).map((r) => [r.id, P.MAX_STACK]));
  const off = P.rollOffer(P.mulberry32(1), capped, 3);
  assert.equal(off.length, 3); for (const r of off) assert.ok(!capped[r.id]);
  const share = (luck) => { let rare = 0, tot = 0; const rng = P.mulberry32(99); for (let i = 0; i < 400; i++) for (const r of P.rollOffer(rng, {}, 3, luck)) { tot++; if (r.rarity !== "common") rare++; } return rare / tot; };
  assert.ok(share(0.4) > share(0));
});
t("rollOffer never returns fewer than available / empty pool safe", () => {
  const all = Object.fromEntries(P.RELICS.map((r) => [r.id, P.MAX_STACK]));
  assert.deepEqual(P.rollOffer(Math.random, all, 3), []);
});
t("mutatorSheet multiplies and ignores unknown ids", () => {
  const s = P.mutatorSheet(["swarm", "haste", "nope"]);
  assert.ok(Math.abs(s.count - 1.45) < 1e-9 && s.speed === 1.25);
  assert.ok(Math.abs(s.score - 1.25 * 1.3) < 1e-9);
  assert.equal(P.mutatorSheet(["glass"]).heartsMult, 0.5);
  assert.equal(P.mutatorSheet([]).score, 1);
});
t("mastery levels: monotonic, capped, fractions sane", () => {
  assert.equal(P.masteryLevel(0).level, 0);
  let last = -1;
  for (let xp = 0; xp < 60000; xp += 137) { const l = P.masteryLevel(xp); assert.ok(l.level >= last); last = l.level; assert.ok(l.frac >= 0 && l.frac <= 1); }
  assert.equal(P.masteryLevel(1e9).level, P.MASTERY_MAX);
  assert.equal(P.masteryLevel(P.masteryXpFor(1)).level, 1);
  assert.equal(P.masteryLevel(P.masteryXpFor(1) - 1).level, 0);
});
t("mastery bonuses accumulate; start relic from level 3; rerolls from 5 and 10", () => {
  assert.equal(P.masteryBonuses(0).startRelic, false);
  assert.equal(P.masteryBonuses(3).startRelic, true);
  assert.equal(P.masteryBonuses(5).rerolls, 1);
  assert.equal(P.masteryBonuses(10).rerolls, 2);
  assert.ok(P.masteryBonuses(10).mods.dmg > P.masteryBonuses(1).mods.dmg);
});
t("runXp scales with difficulty and boss kill", () => {
  const base = P.runXp({ score: 5000, levelsCleared: 1 });
  assert.ok(P.runXp({ score: 5000, levelsCleared: 1, diff: P.diffById("mythic") }) > base);
  assert.ok(P.runXp({ score: 5000, levelsCleared: 1, bossKilled: true }) > base);
});
console.log(`\n${n} tests passed`);
