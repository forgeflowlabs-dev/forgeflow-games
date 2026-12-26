// hunt_continue_gate.mjs -- lane HUNT repro: CONTINUE in COLD after the Cold
// realm boss died (gate raised, saved) but before the player stepped through
// it: the gate is never raised again, so quest step cold.8 "Cross the Drift"
// (step through the portal) has no portal and no waypoint.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_continue_gate.mjs
//
// REAL: combat/bossEncounters.js (spawnBoss force path, _onDeath writes the
// gate record into progression.bossGates + saves; _restoreGate runs only from
// setRealm), world/portal.js, progression/progression.js (save/load v4,
// continueRun), quests/questSystem.js (cold.7 -> cold.8, waypoint),
// combat/enemies.js, combat/damageable.js, world/shrine.js, quests/events.js.
// STUB: terrain (analytic), GPU objects, main.js's enterRealm (its call order
// minus the GPU) and main.js's onContinue (main.js:1536-1557 verbatim logic:
// continueRun, then enterRealm ONLY if the saved realm differs from the boot
// realm 'cold', else just place()).
globalThis.document = globalThis.document || { getElementById: () => null };
const THREE = await import("three");
const { registerShaders } = await import("../src/shaders/registry.js");
registerShaders();
const { bus } = await import("../src/quests/events.js");
const { QuestSystem } = await import("../src/quests/questSystem.js");
const { input } = await import("../src/core/input.js");
const { CharacterController } = await import("../src/character/controller.js");
const { DamageableRegistry } = await import("../src/combat/damageable.js");
const combatData = await import("../src/combat/combatData.js");
const { Enemies } = await import("../src/combat/enemies.js");
const { Progression, SAVE_KEY } = await import("../src/progression/progression.js");
const { SpawnShrine } = await import("../src/world/shrine.js");
const { BossEncounters } = await import("../src/combat/bossEncounters.js");
const { RealmPortal } = await import("../src/world/portal.js");

const terrain = {
    realm: "cold", playRadius: 620,
    heightAt(x, z) { return 4 * Math.sin(x / 190) * Math.cos(z / 230); },
    normalAt(x, z, out) {
        const hx = this.heightAt(x + 1, z) - this.heightAt(x - 1, z);
        const hz = this.heightAt(x, z + 1) - this.heightAt(x, z - 1);
        return out.set(-hx / 2, 1, -hz / 2).normalize();
    },
    edge01(x, z) { return Math.max(0, Math.min(1, (Math.hypot(x, z) - 540) / 80)); },
    clampToPlayArea(v) { const d = Math.hypot(v.x, v.z); if (d > 620) { v.x *= 620 / d; v.z *= 620 / d; } },
};
const scene = { add() {}, remove() {} };
const box = (v) => ({ value: v });
const uniforms = {
    sssStrength: box(1), sssRadius: box(1), glintIntensity: box(0.55), glintGrazing: box(1),
    uCameraPos: box(new THREE.Vector3()), uViewProj: box(new THREE.Matrix4()), uTime: box(0),
    uSunDir: box(new THREE.Vector3(0, 1, 0)), uSunColor: box(new THREE.Vector3(1, 1, 1)),
    uResolution: box(new THREE.Vector2(1, 1)),
};
const shadows = { registerCaster() {}, makeCasterMaterial() { return { dispose() {} }; } };
const crystals = { scene, shadows, material: { uniforms } };
const rig = {
    yaw: 0, getFlatForward(o) { return o.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); },
    getFlatRight(o) { return o.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); },
    addTrauma() {}, camera: { matrixWorld: new THREE.Matrix4() },
};
const vis = {
    _slotInst: [], spawnUnit(i) { this._slotInst[i] = { tint: new Float32Array(4), state: new Float32Array(4) }; },
    spawn(i) { this.spawnUnit(i); }, free(i) { this._slotInst[i] = null; },
    drive() {}, driveBolt() {}, driveClip() {}, update() {},
};

/** main.js boot order: character at (0,0) -> shrine -> progression (loads the
 *  blob) -> shrine.register -> _posFor -> portal -> bossEncounters -> quests. */
function boot() {
    terrain.realm = "cold";
    const registry = new DamageableRegistry();
    const character = new CharacterController(terrain);
    character.position.set(0, terrain.heightAt(0, 0), 0);
    const shrine = new SpawnShrine(terrain, crystals, 5.0, 5.5);
    const enemies = new Enemies(scene, terrain, registry, character, combatData, null);
    enemies.attachVis(vis);
    const progression = new Progression(character, registry, null);
    shrine.register(progression);
    const w = { registry, character, shrine, enemies, progression, realm: "cold", offs: [] };
    progression._posFor = () => ({ x: character.position.x, z: character.position.z,
        facing: character.facing || 0, realm: w.realm });
    enemies.progression = progression;
    const portal = new RealmPortal(terrain, crystals);
    const bosses = new BossEncounters(enemies, registry, character, combatData, terrain, null);
    bosses.progression = progression; bosses.shrine = shrine; bosses.portal = portal;
    w.portal = portal; w.bosses = bosses;
    bosses.enterRealm = (t) => enterRealm(w, t);
    w.quest = new QuestSystem({ terrain, character, rig, registry, enemies, bosses, portal,
        shrine, progression, bus, input, crystals, getRealm: () => w.realm });
    return w;
}
async function enterRealm(w, token) {          // main.js:667 order, minus the GPU
    w.bosses.setRealm(token);
    w.enemies.clear();
    await Promise.resolve();
    terrain.realm = token;
    w.shrine.setRealm(token);
    w.realm = token;
    bus.emit("realm:entered", { realm: token });
    return token;
}
function dispose(w) {
    w.quest.dispose();
    if (w.progression._unsubRealm) w.progression._unsubRealm();
    w.enemies.clear();
}
const DT = 1 / 60;
function frame(w) {
    w.character.update(DT, rig);
    w.registry.update(DT);
    w.shrine.update(DT);
    w.enemies.update(DT);
    w.bosses.update(DT);
    w.portal.update(DT, w.character.position.x, w.character.position.z);
    w.progression.update(DT);
    w.quest.update(DT);
    w.registry.endFrame();
}
async function steps(w, n) { for (let i = 0; i < n; i++) { frame(w); if ((i & 7) === 7) await Promise.resolve(); } }

// ------------------------------------------------ RUN 1: kill the Cold realm boss
localStorage.clear();
let w = boot();
const P = w.progression;
P.newGame();
P.setTestMode(true);                 // level floors lifted (as the lane probes do)
P.graceUntil = 1e9;
P.level = 8; P._refreshNeed();
await steps(w, 2);
// Cold chain to its realm-boss step (cold.7 = index 6): fast-forward the
// earlier steps exactly as a played save would carry them.
w.quest.main.cold = 6;
P.bossesKilled["cold:mini"] = true;
w.quest._dirty = true;
await steps(w, 2);
const stepBefore = w.quest.tracked && w.quest.tracked.stepId;
w.bosses.spawnBoss("realm");          // the director's documented force path
for (let k = 0; k < 40 && w.bosses.state !== "idle"; k++) {
    const s = w.bosses.bossId > 0 ? w.registry.slot(w.bosses.bossId) : -1;
    if (s >= 0 && w.registry.hp[s] > 0) w.registry.damage(w.bosses.bossId, w.registry.hp[s] + 1, { tag: "hunt" });
    await steps(w, 20);
}
await steps(w, 20);
// Walk away from the gate (not into it) and save -- e.g. the player quits here.
w.character.position.set(w.portal.x + 40, 0, w.portal.z + 40);
await steps(w, 5);
P.save();
const run1 = {
    stepBefore, bossKilled: !!P.bossesKilled["cold:realm"],
    stepAfterKill: w.quest.tracked && w.quest.tracked.stepId,
    portalOpen: w.portal.isOpen, gateRecord: P.bossGates.cold || null,
    waypointKind: w.quest.waypoint && w.quest.waypoint.kind,
};
console.log("RUN1 (live session) " + JSON.stringify(run1));
const blob = JSON.parse(localStorage.getItem(SAVE_KEY));
console.log("SAVED blob: bossGates=" + JSON.stringify(blob.bossGates) + " pos.realm=" +
    (blob.pos && blob.pos.realm) + " quest.main=" + JSON.stringify(blob.quest.main));
dispose(w);

// ------------------------------------------------ RUN 2: reload -> CONTINUE
w = boot();
const P2 = w.progression;
// main.js onContinue (1536-1557): continueRun, then enterRealm only if the
// saved realm differs from the boot realm, else place().
P2.continueRun();
const sp = P2.savedPos;
let calledEnterRealm = false;
if (sp) {
    const place = () => { w.character.position.set(sp.x, terrain.heightAt(sp.x, sp.z), sp.z); };
    if (sp.realm && sp.realm !== w.realm) { calledEnterRealm = true; await enterRealm(w, sp.realm); place(); }
    else place();
}
P2.graceUntil = 1e9;
await steps(w, 600);                  // 10 s of play
const run2 = {
    savedRealm: sp && sp.realm, calledEnterRealm,
    step: w.quest.tracked && w.quest.tracked.stepId,
    gateRecordStillSaved: P2.bossGates.cold || null,
    directorSeesGate: !!w.bosses._gateFor("cold"),
    portalOpen: w.portal.isOpen,
    questWaypoint: w.quest.waypoint,
};
console.log("RUN2 (after reload + CONTINUE, 10 s) " + JSON.stringify(run2));
// Contrast: any realm round-trip (the TEMP dev keys 6 then 6) re-raises it.
await enterRealm(w, "sand"); await steps(w, 5);
await enterRealm(w, "cold"); await steps(w, 30);
console.log("AFTER a sand->cold round trip: portalOpen=" + w.portal.isOpen +
    " waypoint=" + JSON.stringify(w.quest.waypoint && { kind: w.quest.waypoint.kind }));
console.log("VERDICT " + (run1.portalOpen && run2.gateRecordStillSaved && !run2.portalOpen && run2.step === "cold.8"
    ? "BUG: the Cold gate is saved but never re-raised on CONTINUE in Cold; cold.8 'Cross the Drift' has no portal and no waypoint"
    : "not reproduced"));
process.exit(0);
