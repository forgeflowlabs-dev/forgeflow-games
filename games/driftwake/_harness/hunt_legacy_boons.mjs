// hunt_legacy_boons.mjs -- lane HUNT repro: a pre-v4 (legacy) save whose
// Wardens are already dead never receives their boon picks or their
// first-kill Wake Glass -- the pairs stay "locked" for the rest of the run,
// because the offer is minted only by a LIVE 'boss:killed' {first:true}
// (boons.js:125, shop.js:126) and a dead boss is never re-offered
// (bossEncounters _isKilled).
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_legacy_boons.mjs
//
// REAL: progression/progression.js (v3 load -> v4 sections with legacy:true),
// progression/{modifiers,boons,relics,shop}.js, quests/questSystem.js (the
// veteran path), quests/events.js. STUB: a still controller; the v3 blob is
// written with the keys the shipped v3 code wrote (bossEncounters'
// "<realm>:<kind>" flags, progression's always-empty boons: []).
import { installDom } from "./node_dom_shim.mjs";
installDom();
const { bus } = await import("../src/quests/events.js");
const { CharacterController } = await import("../src/character/controller.js");
const { Progression, SAVE_KEY } = await import("../src/progression/progression.js");
const { Modifiers } = await import("../src/progression/modifiers.js");
const { Boons, PAIR_KEYS } = await import("../src/progression/boons.js");
const { Relics } = await import("../src/progression/relics.js");
const { Shop } = await import("../src/progression/shop.js");
const { QuestSystem } = await import("../src/quests/questSystem.js");

localStorage.clear();
localStorage.setItem(SAVE_KEY, JSON.stringify({
    schemaVer: 3, level: 11, xp: 120, driftmarks: 0, spellsUnlocked: [1, 2, 3, 4, 5],
    boons: [], realmsUnlocked: ["cold", "sand"],
    bossesKilled: { "cold:mini": true, "cold:realm": true, "sand:mini": true },
    bossGates: {}, lastShrineId: "cold_spawn", restedBank: 0, lastSeenTs: Date.now(),
    objectiveState: {}, deaths: 2, pos: { x: 10, z: 10, facing: 0, realm: "sand" },
}));
const terrain = { heightAt() { return 0; }, normalAt(x, z, o) { return o.set(0, 1, 0); } };
const character = new CharacterController(terrain);
const progression = new Progression(character, null, null);
const ctx = { character, progression, bus, getRealm: () => "sand" };
const mods = new Modifiers(ctx);
const relics = new Relics(ctx);
const boons = new Boons(ctx);
const shop = new Shop(ctx);
const quests = new QuestSystem(ctx);
progression.continueRun();                                   // CONTINUE
for (let i = 0; i < 120; i++) { progression.update(1 / 60); quests.update(1 / 60); }

const states = {};
for (const k of PAIR_KEYS) states[k] = boons.stateOf(k);
console.log(JSON.stringify({
    loadedSchema: progression._loadedVer,
    bossesKilled: Object.keys(progression.bossesKilled),
    questMain: quests.main,
    boonStates: states, boonPending: boons.pending, wakeGlass: shop.glass,
    activeBoons: boons.activeIds(),
}));
const deadPairs = ["cold.mini", "cold.realm", "sand.mini"];
const lost = deadPairs.filter((k) => boons.stateOf(k) === "locked");
console.log("VERDICT " + (lost.length
    ? "NEVER GRANTED: " + lost.length + " Wardens already dead in the legacy save (" + lost.join(", ") +
      ") leave their boon pairs 'locked' forever, and their first-kill Wake Glass (100/150/100) is never paid (wallet " + shop.glass + ")"
    : "legacy kills were backfilled"));
process.exit(0);
