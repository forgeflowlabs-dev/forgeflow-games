/* Dungeon Forge — achievements selftest.   node runtime/sim/achievements.selftest.cjs
 * achievements.json (seeded to the portal) must equal ACH_DEFS, tiers must be
 * valid, and every slug must actually be unlockable by the tracker. */
"use strict";
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

let PASS = 0, FAIL = 0;
const ok = (c, n, x) => { if (c) { PASS++; console.log("  ok  " + n); } else { FAIL++; console.log("  FAIL " + n + (x != null ? " — " + x : "")); } };

(async () => {
  const root = path.join(__dirname, "..", "..");
  const { ACH_DEFS, DfAchTracker } = await import(pathToFileURL(path.join(root, "runtime/3d/df_achievements.js")));
  const json = JSON.parse(fs.readFileSync(path.join(root, "achievements.json"), "utf8"));
  console.log("[defs]");
  ok(ACH_DEFS.length === 25, "25 achievements (" + ACH_DEFS.length + ")");
  ok(JSON.stringify(json) === JSON.stringify(ACH_DEFS), "achievements.json == ACH_DEFS");
  const TIERS = new Set(["bronze", "silver", "gold", "diamond"]);
  ok(ACH_DEFS.every((d) => TIERS.has(d.tier)), "every tier is bronze/silver/gold/diamond");
  ok(new Set(ACH_DEFS.map((d) => d.slug)).size === ACH_DEFS.length, "slugs unique");
  ok(ACH_DEFS.every((d) => /^[a-z0-9_]+$/.test(d.slug) && d.name && d.description), "slugs snake_case, names + descriptions present");
  const src = fs.readFileSync(path.join(root, "runtime/3d/df_achievements.js"), "utf8");
  const missing = ACH_DEFS.filter((d) => !src.includes(`_u("${d.slug}")`)).map((d) => d.slug);
  ok(!missing.length, "every slug has an unlock call", missing.join(","));
  // the shared module must stay identical to the board-game copy
  const mine = fs.readFileSync(path.join(root, "runtime/3d/ffg_achievements.js"), "utf8");
  const ref = path.join(root, "..", "checkers", "runtime", "3d", "ffg_achievements.js");
  if (fs.existsSync(ref)) ok(mine === fs.readFileSync(ref, "utf8"), "ffg_achievements.js matches the shared copy (games/checkers)");

  console.log("[tracker]");
  global.localStorage = { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); } };
  const got = new Set(), counters = {};
  const ach = {
    unlock: (s) => got.add(s), bump: (k, n = 1) => (counters[k] = (counters[k] || 0) + n),
    get: (k) => counters[k] || 0, setMax: (k, v) => { if (v > (counters[k] || 0)) counters[k] = v; return counters[k]; },
  };
  const keys = ["sample:fantasy", "community:x"];
  const T = new DfAchTracker({}, ach, keys);
  const player = { id: "me", cls: "knight", gold: 40 };
  const esc = (o = {}) => Object.assign({
    myId: "me", session: null, opts: { scoreKey: "sample:fantasy" },
    d: { floors: [{}, {}], difficulty: 1 },
    run: { players: [player], enemies: [{ id: "e1", K: { boss: true } }, { id: "e2", K: {} }] },
    me: () => player,
  }, o);
  const E1 = esc();
  T.runStart(E1);
  T.onEvent({ type: "edied", id: "e2", by: "someoneElse" }, E1);
  ok(!got.has("first_blood"), "a teammate's kill doesn't count for me");
  T.onEvent({ type: "edied", id: "e1", by: "me" }, E1);
  ok(got.has("first_blood") && got.has("boss_slayer"), "kill → first_blood; boss kill → boss_slayer");
  T.onEvent({ type: "levelup", id: "me", level: 5 }, E1);
  ok(got.has("level_5") && !got.has("level_10"), "level 5 → level_5 only");
  T.onEvent({ type: "pdied", id: "me" }, E1);
  T.onEvent({ type: "escape", id: "me", t: 90 }, E1);
  ok(got.has("first_escape") && got.has("speedrunner") && !got.has("deathless"), "escape with a death: first_escape + speedrunner, not deathless");
  player.cls = "barbarian"; T.runStart(E1); T.onEvent({ type: "escape", id: "me", t: 300 }, E1);
  ok(got.has("deathless"), "clean escape → deathless");
  player.cls = "sorceress"; T.onEvent({ type: "escape", id: "me", t: 300 }, E1);
  ok(!got.has("all_classes"), "3 classes is not all_classes");
  player.cls = "rogue"; T.onEvent({ type: "escape", id: "me", t: 300 }, E1);
  ok(got.has("all_classes"), "4 classes escaped → all_classes");
  ok(!got.has("forge_master"), "one built-in delve is not forge_master");
  const E2 = esc({ opts: { scoreKey: "community:x" }, d: { floors: [{}, {}, {}, {}, {}, {}], difficulty: 3 } });
  T.runStart(E2); T.onEvent({ type: "escape", id: "me", t: 500 }, E2);
  ok(got.has("forge_master"), "every built-in delve escaped → forge_master");
  ok(got.has("deep_delver") && got.has("into_the_abyss"), "6 floors → deep_delver + into_the_abyss");
  ok(got.has("deadly_escape") && got.has("deadly_deathless"), "Deadly, no deaths → deadly_escape + deadly_deathless");
  for (let i = 0; i < 500; i++) T.onEvent({ type: "edied", id: "e2", by: "me" }, E2);
  ok(got.has("slayer_100") && got.has("slayer_500"), "kill counters reach slayer_100 / slayer_500");
  player.gold = 1200; T.onEvent({ type: "loot", id: "me" }, E2);
  ok(got.has("hoarder"), "1,000 gold → hoarder");
  const E3 = esc({ session: {}, run: { players: [player, { id: "b" }], enemies: [] } });
  T.runStart(E3); T.onEvent({ type: "escape", id: "me", t: 400 }, E3);
  ok(got.has("coop_escape"), "co-op escape → coop_escape");
  for (const [t, s] of [["unlock", "key_turner"], ["chest", "treasure_hunter"], ["boom", "barrel_boom"]]) { T.onEvent({ type: t, by: "me" }, E1); ok(got.has(s), t + " → " + s); }
  for (const [t, s] of [["floor", "stair_walker"], ["bought", "merchant_customer"]]) { T.onEvent({ type: t, id: "me" }, E1); ok(got.has(s), t + " → " + s); }
  T.validated(false); ok(!got.has("architect"), "failed validation → no architect");
  T.validated(true); T.playtest(); T.shared();
  ok(got.has("architect") && got.has("test_run") && got.has("share_code"), "builder hooks → architect / test_run / share_code");
  T.onEvent({ type: "levelup", id: "me", level: 10 }, E1);
  ok(got.size === 25, "all 25 reachable through the tracker (" + got.size + ")", ACH_DEFS.filter((d) => !got.has(d.slug)).map((d) => d.slug).join(","));
  let threw = false; try { T.onEvent({ type: "escape", id: "me", t: 1 }, {}); } catch (e) { threw = true; }
  ok(!threw, "a malformed event can never throw into the run");

  console.log(`\n${PASS} passed, ${FAIL} failed`);
  process.exit(FAIL ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
