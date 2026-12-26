// f1_continue_gates.mjs -- lane F1 proof for hunt bug 1 across ALL THREE
// realm gates: kill the realm boss in Cold / Sand / Ash, walk away from the
// gate (do not step through), save, reload, CONTINUE -> is the gate standing
// again, at the recorded spot, leading to the right realm, and (Cold, Sand)
// does the quest's "cross the gate" step point its waypoint at it?
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f1_continue_gates.mjs
//
// REAL: combat/bossEncounters.js (force path, _onDeath gate record + save,
// setRealm/_restoreGate, the F1 'run:loaded' sync), world/portal.js,
// progression/progression.js (save/load v4, continueRun -> 'run:loaded',
// standRestored), quests/questSystem.js (waypoint), combat/enemies.js,
// combat/damageable.js, world/shrine.js, quests/events.js.
// STUB: analytic terrain, GPU objects, main.js's enterRealm (its call order
// minus the GPU) and main.js's onContinue AS FIXED BY F1 (continueRun; time
// held; enterRealm only when the saved realm differs from the boot realm;
// place; standRestored; release time).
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
const S = { freezeTime: false };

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
    const w = { registry, character, shrine, enemies, progression, realm: "cold" };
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
async function enterRealm(w, token) {          // main.js enterRealm order, minus the GPU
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
    if (w.bosses.dispose) w.bosses.dispose();
    w.enemies.clear();
}
const DT = 1 / 60;
function frame(w) {
    const dt = S.freezeTime ? 0 : DT;
    w.character.update(dt, rig);
    w.registry.update(dt);
    w.shrine.update(dt);
    w.enemies.update(dt);
    w.bosses.update(dt);
    w.portal.update(dt, w.character.position.x, w.character.position.z);
    w.progression.update(dt);
    w.quest.update(dt);
    w.registry.endFrame();
}
async function steps(w, n) { for (let i = 0; i < n; i++) { frame(w); if ((i & 7) === 7) await new Promise((r) => setImmediate(r)); } }

// Realm-boss step index per realm (questData.js: cold.7, sand.5, ash.5).
const BOSS_STEP = { cold: 6, sand: 4, ash: 4 };
const NEXT = { cold: "sand", sand: "ash", ash: "cold" };
const results = [];
for (const R of ["cold", "sand", "ash"]) {
    // ------------------------------ RUN 1: reach R, kill its realm boss, walk away, save
    localStorage.clear();
    let w = boot();
    const P = w.progression;
    P.newGame();
    P.setTestMode(true);
    P.graceUntil = 1e9;
    P.level = 12; P._refreshNeed();
    await steps(w, 2);
    if (R !== "cold") {
        P.realmsUnlocked.push("sand"); if (R === "ash") P.realmsUnlocked.push("ash");
        for (const r of ["cold", "sand"]) {
            if (r === R) break;
            w.quest.main[r] = 99;                       // earlier chains done
            P.bossesKilled[r + ":mini"] = true; P.bossesKilled[r + ":realm"] = true;
        }
        await enterRealm(w, R);
        await steps(w, 4);
    }
    w.quest.main[R] = BOSS_STEP[R];
    P.bossesKilled[R + ":mini"] = true;
    w.quest._dirty = true;
    await steps(w, 2);
    const stepBefore = w.quest.tracked && w.quest.tracked.stepId;
    w.bosses.spawnBoss("realm");
    for (let k = 0; k < 40 && w.bosses.state !== "idle"; k++) {
        const s = w.bosses.bossId > 0 ? w.registry.slot(w.bosses.bossId) : -1;
        if (s >= 0 && w.registry.hp[s] > 0) w.registry.damage(w.bosses.bossId, w.registry.hp[s] + 1, { tag: "f1" });
        await steps(w, 20);
    }
    await steps(w, 20);
    const live = { portalOpen: w.portal.isOpen, x: w.portal.x, z: w.portal.z, token: w.portal.token,
        step: w.quest.tracked && w.quest.tracked.stepId,
        waypoint: w.quest.waypoint ? w.quest.waypoint.kind : null };
    w.character.position.set(w.portal.x + 40, 0, w.portal.z + 40);
    await steps(w, 5);
    P.save();
    const blob = JSON.parse(localStorage.getItem(SAVE_KEY));
    dispose(w);

    // ------------------------------ RUN 2: reload -> title (frozen) -> CONTINUE
    w = boot();
    const P2 = w.progression;
    S.freezeTime = true;                           // title menu: frozen frames
    await steps(w, 30);
    const titleGate = w.portal.isOpen;
    // main.js onContinue as fixed by F1.
    P2.continueRun();
    const sp = P2.savedPos;
    const place = () => {
        w.character.position.set(sp.x, terrain.heightAt(sp.x, sp.z), sp.z);
        if (P2.standRestored) P2.standRestored();   // absent before F1 (HEAD before-run)
        S.freezeTime = false;
    };
    if (sp && sp.realm !== w.realm) {
        let done = false;
        enterRealm(w, sp.realm).then(() => { place(); done = true; });
        for (let i = 0; i < 20 && !done; i++) await steps(w, 1);
    } else if (sp) place();
    P2.graceUntil = 1e9;
    await steps(w, 600);
    const back = { realm: w.realm, portalOpen: w.portal.isOpen, x: w.portal.x, z: w.portal.z,
        token: w.portal.token, from: w.portal.from,
        step: w.quest.tracked && w.quest.tracked.stepId,
        waypoint: w.quest.waypoint ? w.quest.waypoint.kind : null };
    const rec = blob.bossGates && blob.bossGates[R];
    const ok = live.portalOpen && rec && back.realm === R && back.portalOpen &&
        back.x === rec.x && back.z === rec.z && back.token === NEXT[R] && back.from === R &&
        (R === "ash" || back.waypoint === "portal");
    results.push(ok);
    console.log(JSON.stringify({ realm: R, stepBefore, live, savedGate: rec, savedPosRealm: blob.pos && blob.pos.realm,
        titleGateOpen: titleGate, afterContinue10s: back, ok }));
    dispose(w);
}
console.log("VERDICT " + (results.every(Boolean)
    ? "FIXED: CONTINUE re-raises the standing realm gate in Cold, Sand and Ash (" + results.length + "/3)"
    : "BUG: " + results.filter((x) => !x).length + " of 3 realm gates not standing after CONTINUE"));
process.exit(results.every(Boolean) ? 0 : 1);
