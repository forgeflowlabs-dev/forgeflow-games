// hunt_travel_lights.mjs -- lane HUNT repro: cross-realm FAST TRAVEL lights the
// ORIGIN shrine's id in the DESTINATION realm (a free shrine activation).
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_travel_lights.mjs
//
// REAL: ui/shrineMenu.js (open, the Travel page chip click, travel(),
// _waitReground, _place), progression/progression.js (_touchShrines runs in
// update(dt) even at dt 0 -- main.js:1273 calls it unconditionally),
// quests/questSystem.js (its 'shrine:activated' listener: the Echo's line),
// world/shrine.js (anchors frozen across realms, the 3-frame re-ground
// countdown counted in FRAMES even while frozen), quests/events.js.
// STUB: the DOM (node_dom_shim), a flat terrain, GPU objects, main.js's
// enterRealm -- in main.js's ORDER: shrine.setRealm (starts the 3-frame
// countdown) ... `await sky.solve()` ... realmToken = token, emit
// 'realm:entered'. sky.solve() awaits four readRenderTargetPixelsAsync
// readbacks that three r172 polls with setTimeout (three.core.js probeAsync),
// not per frame, so how many FRAMES it spans depends on the GPU; this repro
// runs it at 0, 1, 2 and 3 frames.
import { installDom } from "./node_dom_shim.mjs";
const dom = installDom();

const THREE = await import("three");
const { registerShaders } = await import("../src/shaders/registry.js");
registerShaders();
const { bus } = await import("../src/quests/events.js");
const { initInput } = await import("../src/core/input.js");
const { S } = await import("../src/core/settings.js");
const { CharacterController } = await import("../src/character/controller.js");
const { DamageableRegistry } = await import("../src/combat/damageable.js");
const { Progression } = await import("../src/progression/progression.js");
const { SpawnShrine } = await import("../src/world/shrine.js");
const realms = await import("../src/world/realms.js");
const { Modifiers } = await import("../src/progression/modifiers.js");
const { Boons } = await import("../src/progression/boons.js");
const { Relics } = await import("../src/progression/relics.js");
const { Shop } = await import("../src/progression/shop.js");
const { ShrineMenu } = await import("../src/ui/shrineMenu.js");
const { QuestSystem } = await import("../src/quests/questSystem.js");

const terrain = {
    realm: "cold", heightAt() { return 0; },
    normalAt(x, z, out) { return out.set(0, 1, 0); },
    edge01() { return 0; }, clampToPlayArea() {},
};
const scene = { add() {}, remove() {} };
const box = (v) => ({ value: v });
const uniforms = {
    sssStrength: box(1), sssRadius: box(1), glintIntensity: box(0.55), glintGrazing: box(1),
    uCameraPos: box(new THREE.Vector3()), uViewProj: box(new THREE.Matrix4()), uTime: box(0),
    uSunDir: box(new THREE.Vector3(0, 1, 0)), uSunColor: box(new THREE.Vector3(1, 1, 1)),
    uResolution: box(new THREE.Vector2(1, 1)),
};
const shadows = { registerCaster() {}, makeCasterMaterial() { return { dispose() {} }; }, receiverUniforms() { return {}; } };
const crystals = { scene, shadows, material: { uniforms } };
const rig = {
    yaw: 0, roll: 0, _first: false, pivotVel: new THREE.Vector3(),
    getFlatForward(out) { return out.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); },
    getFlatRight(out) { return out.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); },
    addTrauma() {},
};
const wake = { wakeUniforms: { uWakeAlbedo: { value: new Float32Array([0.895, 0.920, 0.965]) } } };
initInput(dom.canvas, {});
dom.lock();

localStorage.clear();
const registry = new DamageableRegistry();
const character = new CharacterController(terrain);
character.position.set(0, 0, 0);
const shrine = new SpawnShrine(terrain, crystals, 5.0, 5.5);
const progression = new Progression(character, registry, null);
shrine.register(progression);
const W = { realm: "cold", solveFrames: 0, log: [] };
const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
const ctx = {
    scene, terrain, character, rig, registry, shrine, progression, bus, S, realms, wake,
    bosses: { state: "idle" },
    getRealm: () => W.realm,
    enterRealm: async (token) => {
        // main.js:667-778 order, minus the GPU work.
        await Promise.resolve();                 // enemyVis.load
        terrain.realm = token;                   // terrain.applyRealm
        shrine.setRealm(token);                  // main.js:740 -> 3-frame countdown
        for (let i = 0; i < W.solveFrames; i++) await raf();   // await sky.solve()
        W.realm = token;                         // realmToken = token
        bus.emit("realm:entered", { realm: token });           // main.js:767
        return token;
    },
};
new Modifiers(ctx); new Relics(ctx); new Boons(ctx); new Shop(ctx);
const menu = new ShrineMenu(ctx);
const quests = new QuestSystem(ctx);
for (const ev of ["shrine:activated", "dialogue", "realm:entered", "shrine:travelled"]) {
    bus.on(ev, (p) => W.log.push({ ev, p: p == null ? null : JSON.parse(JSON.stringify(p)) }));
}

const DT = 1 / 60;
function frame() {
    const dt = S.freezeTime ? 0 : DT;       // main.js:1105
    shrine.update(dt);                       // main.js:1214
    progression.update(dt);                  // main.js:1273 (unconditional)
    quests.update(dt);                       // main.js:1281
    menu.update(dt);
    registry.endFrame();
}
async function pump(n) {
    for (let i = 0; i < n; i++) {
        dom.pumpFrames(1, frame);
        // A browser drains EVERY microtask before the next rAF task: a
        // macrotask hop does the same here (two Promise ticks did not, and
        // fabricated a leak at solveFrames 3).
        await new Promise((r) => setImmediate(r));
    }
}
async function enter(token) {
    let done = false;
    ctx.enterRealm(token).then(() => { done = true; });
    for (let i = 0; i < 50 && !done; i++) await pump(1);
}
function tp(x, z) { character.position.set(x, 0, z); character.velocity.set(0, 0, 0); }
const $ = (sel, root) => (root || document).querySelector(sel);

progression.newGame();
S.freezeTime = false;
await pump(3);
// Light Cold's spawn shrine and shrine_e (positions[1]) by standing on them.
const P = shrine.positions;
tp(P[0].sx, P[0].sz); await pump(3);
tp(P[1].sx, P[1].sz); await pump(3);
// Open Sand and light its spawn shrine (the travel destination).
progression.realmsUnlocked.push("sand");
const AWAY = [150, 150];               // > 6 m from every anchor (portal-like)
tp(AWAY[0], AWAY[1]); await pump(2);
W.solveFrames = 3;
await enter("sand"); await pump(5);
tp(P[0].sx, P[0].sz); await pump(3);
tp(AWAY[0], AWAY[1]); await pump(2);
W.solveFrames = 3;
await enter("cold"); await pump(5);
console.log("setup  cold lit=" + JSON.stringify(progression.litShrines("cold")) +
    "  sand lit=" + JSON.stringify(progression.litShrines("sand")));

let bugRuns = 0;
for (const nFrames of [0, 1, 2, 3]) {
    // Stand on Cold shrine_e, make sure Sand's shrine_e is DORMANT, then travel
    // to Sand's spawn shrine through the real menu.
    const sandLit = progression.litShrines("sand");
    const at = sandLit.indexOf("shrine_e");
    if (at >= 0) sandLit.splice(at, 1);
    tp(P[1].sx, P[1].sz); await pump(3);
    const dAnchor = Math.hypot(character.position.x - P[1].x, character.position.z - P[1].z);
    menu.open(menu.reach);
    dom.key("Digit2");                                   // Travel page
    const chip = $('[data-act="travel:sand:cold_spawn"]', $("#dw-shrine"));
    W.solveFrames = nFrames;
    const i0 = W.log.length;
    dom.click(chip);
    await pump(12);
    const evs = W.log.slice(i0);
    const act = evs.filter((e) => e.ev === "shrine:activated");
    const dlg = evs.filter((e) => e.ev === "dialogue");
    const leaked = progression.isShrineLit("sand", "shrine_e");
    if (leaked) bugRuns++;
    console.log(JSON.stringify({
        solveFrames: nFrames, menuOpenAtAnchorM: +dAnchor.toFixed(2),
        landedRealm: W.realm, sandShrineE_litAfterTravel: leaked,
        sandLit: progression.litShrines("sand").slice(),
        activations: act.map((e) => e.p.realm + ":" + e.p.id + (e.p.first ? "(first)" : "")),
        echoLines: dlg.map((e) => e.p.shrine ? e.p.shrine.realm + ":" + e.p.shrine.id + " '" + e.p.shrine.name + "'" : e.p.id),
        sandRingLit: quests.ringLit("sand"),
    }));
    // back to Cold for the next run (from off-shrine ground)
    tp(AWAY[0], AWAY[1]); await pump(2);
    W.solveFrames = 3;
    await enter("cold"); await pump(5);
}
console.log("VERDICT " + (bugRuns > 0
    ? "BUG: cross-realm travel lit the ORIGIN shrine (shrine_e) in Sand without the player ever being there, in "
      + bugRuns + " of 4 sky.solve frame counts"
    : "no leak") );
process.exit(0);
