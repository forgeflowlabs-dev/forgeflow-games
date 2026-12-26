// f1_legacy_once.mjs -- lane F1 proof for hunt bug 4: a v1-v3 save whose
// Wardens already died receives their boon offers and first-kill Wake Glass
// EXACTLY ONCE.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f1_legacy_once.mjs
//
// REAL: progression/progression.js (load v3 -> sections with legacy:true,
// save writes v4, the F1 title no-save), progression/{modifiers,boons,relics,
// shop}.js, ui/boonPick.js (the offer queue -> modal), quests/events.js.
// Each "page" is a fresh set of systems over the same localStorage.
//   P1 boot to the TITLE (register-time read): backfilled, NO offer events;
//      tab closed on the title -> the blob is still v3 (F1 title no-save)
//   P2 boot -> CONTINUE: 3 'boon:offer' (legacy) + one glass reward; the pick
//      opens ~1.5 s of game time in; take one boon; save -> v4 blob
//   P3 boot -> CONTINUE (crash-free reload): NOT legacy -> glass stays 350,
//      2 pending, 0 offers -- nothing paid twice
//   P4 a v3 blob, CONTINUE, NO save, reload, CONTINUE: still 350 (pure)
//   P5 a v3 blob carrying only the DISPLAY-NAME flag (progression._onKill's
//      spelling): the pair and its glass are found by name
import { installDom } from "./node_dom_shim.mjs";
const dom = installDom();
const { bus } = await import("../src/quests/events.js");
const { initInput } = await import("../src/core/input.js");
const { S } = await import("../src/core/settings.js");
const { CharacterController } = await import("../src/character/controller.js");
const { Progression, SAVE_KEY } = await import("../src/progression/progression.js");
const { Modifiers } = await import("../src/progression/modifiers.js");
const { Boons, PAIR_KEYS, BOSS_NAMES } = await import("../src/progression/boons.js");
const { Relics } = await import("../src/progression/relics.js");
const { Shop } = await import("../src/progression/shop.js");
const { BoonPick } = await import("../src/ui/boonPick.js");

globalThis.FFG = { shell: { phase: "playing" } };
initInput(dom.canvas, {});
dom.lock();
const terrain = { heightAt() { return 0; }, normalAt(x, z, o) { return o.set(0, 1, 0); } };
const V3 = (killed) => JSON.stringify({
    schemaVer: 3, level: 11, xp: 120, driftmarks: 0, spellsUnlocked: [1, 2, 3, 4, 5],
    boons: [], realmsUnlocked: ["cold", "sand"], bossesKilled: killed,
    bossGates: {}, lastShrineId: "cold_spawn", restedBank: 0, lastSeenTs: Date.now(),
    objectiveState: {}, deaths: 2, pos: { x: 10, z: 10, facing: 0, realm: "cold" },
});
const KILLED = { "cold:mini": true, "cold:realm": true, "sand:mini": true };

let page = null;
function boot() {
    if (page) page.dispose();
    const character = new CharacterController(terrain);
    const progression = new Progression(character, null, null);
    const ctx = { character, progression, bus, S, getRealm: () => "cold" };
    const offers = [], rewards = [];
    const offs = [bus.on("boon:offer", (p) => offers.push(p)),
        bus.on("reward", (p) => { if (p && p.kind === "glass") rewards.push(p.amount); })];
    const mods = new Modifiers(ctx), relics = new Relics(ctx), boons = new Boons(ctx), shop = new Shop(ctx);
    const pick = new BoonPick(ctx);
    page = { progression, boons, shop, pick, offers, rewards,
        dispose() {
            offs.forEach((f) => f()); boons.dispose(); if (shop.dispose) shop.dispose();
            if (relics.dispose) relics.dispose(); if (mods.dispose) mods.dispose();
            if (progression._unsubRealm) progression._unsubRealm();
            pick.el.remove && pick.el.remove();
        } };
    return page;
}
const states = (b) => Object.fromEntries(PAIR_KEYS.map((k) => [k, b.stateOf(k)]));
const blob = () => JSON.parse(localStorage.getItem(SAVE_KEY));
const results = {};

// ------------------------------------------------------------ P1 title only
localStorage.clear();
localStorage.setItem(SAVE_KEY, V3(KILLED));
let p = boot();
const p1 = { pending: p.boons.pending.slice(), glass: p.shop.glass, offers: p.offers.length };
globalThis.dispatchEvent(new dom.Event("beforeunload"));   // as main.js wires it
p.progression.save();                                       // ...and any stray save
p1.blobSchemaAfterTitleUnload = blob().schemaVer;
console.log("P1 title " + JSON.stringify(p1));
results.P1 = p1.pending.length === 3 && p1.glass === 350 && p1.offers === 0 && p1.blobSchemaAfterTitleUnload === 3;

// ------------------------------------------------------------ P2 CONTINUE, take one
p = boot();
p.progression.continueRun();
S.freezeTime = false;
let openedAt = -1;
for (let f = 1; f <= 200 && !p.pick.isOpen; f++) { p.pick.update(1 / 60); if (p.pick.isOpen) openedAt = f; }
const p2 = { offers: p.offers.map((o) => o.bossKey + (o.legacy ? "(legacy)" : "")), rewards: p.rewards.slice(),
    glass: p.shop.glass, pickOpenedAfterFrames: openedAt, pickKey: p.pick.key };
dom.key("Digit1");
p2.afterPick = states(p.boons);
p.progression.save();
const b2 = blob();
p2.savedSchema = b2.schemaVer; p2.savedGlass = b2.wakeGlass; p2.savedBoons = b2.boons; p2.savedOffers = b2.boonOffers;
console.log("P2 continue " + JSON.stringify(p2));
results.P2 = p2.offers.length === 3 && p2.rewards.length === 1 && p2.rewards[0] === 350 && p2.glass === 350 &&
    openedAt >= 89 && openedAt <= 92 && p2.pickKey === "cold.mini" && p2.savedSchema === 4 &&
    p2.savedGlass === 350 && p2.savedOffers.length === 2 && p2.savedBoons.length === 1;

// ------------------------------------------------------------ P3 reload, CONTINUE (v4 now)
p = boot();
p.progression.continueRun();
const p3 = { legacy: p.progression._loadedVer, glass: p.shop.glass, pending: p.boons.pending.slice(),
    states: states(p.boons), offers: p.offers.length, rewards: p.rewards.length };
console.log("P3 reload " + JSON.stringify(p3));
results.P3 = p3.legacy === 4 && p3.glass === 350 && p3.pending.length === 2 && p3.offers === 0 &&
    p3.rewards === 0 && p3.states["cold.mini"] === "chosen";

// ------------------------------------------------------------ P4 no save between two loads
localStorage.setItem(SAVE_KEY, V3(KILLED));
p = boot(); p.progression.continueRun();
const g4a = p.shop.glass;
p = boot(); p.progression.continueRun();                    // crash before any save
const p4 = { first: g4a, second: p.shop.glass, pending: p.boons.pending.slice() };
console.log("P4 no-save reload " + JSON.stringify(p4));
results.P4 = p4.first === 350 && p4.second === 350 && p4.pending.length === 3;

// ------------------------------------------------------------ P5 display-name flag only
localStorage.setItem(SAVE_KEY, V3({ [BOSS_NAMES["sand.realm"]]: true }));
p = boot(); p.progression.continueRun();
const p5 = { flag: BOSS_NAMES["sand.realm"], pending: p.boons.pending.slice(), glass: p.shop.glass };
console.log("P5 name flag " + JSON.stringify(p5));
results.P5 = p5.pending.length === 1 && p5.pending[0] === "sand.realm" && p5.glass === 150;

console.log(JSON.stringify(results));
const ok = Object.values(results).every(Boolean);
console.log("VERDICT " + (ok
    ? "FIXED: legacy Wardens' boon offers (pick opens on CONTINUE; Esc defers to a shrine) and first-kill glass are granted exactly once"
    : "BUG: legacy backfill wrong " + JSON.stringify(results)));
process.exit(ok ? 0 : 1);
