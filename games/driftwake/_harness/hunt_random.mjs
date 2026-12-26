// hunt_random.mjs -- lane HUNT repro for lead 2: Math.random in game source.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_random.mjs
//
// REAL: combat/enemies.js (spawn + AI), combat/encounters.js (the pack
// director), combat/combatData.js (enemyLevelFor), combat/damageable.js,
// quests/questSystem.js's forced onboarding pack (calls enemies.spawn).
// STUB: terrain (flat), GPU objects. Math.random is wrapped to count calls by
// the first src/ frame on the stack, and two IDENTICAL spawns are compared.
globalThis.document = globalThis.document || { getElementById: () => null };
const THREE = await import("three");
const { registerShaders } = await import("../src/shaders/registry.js");
registerShaders();
const { CharacterController } = await import("../src/character/controller.js");
const { DamageableRegistry } = await import("../src/combat/damageable.js");
const combatData = await import("../src/combat/combatData.js");
const { Enemies } = await import("../src/combat/enemies.js");
const { Encounters } = await import("../src/combat/encounters.js");

const real = Math.random;
const sites = {};
Math.random = function () {
    const st = (new Error().stack || "").split("\n");
    let where = "?";
    for (const l of st.slice(2)) {
        const m = /src[\\/]([\w\\/.]+\.js):(\d+)/.exec(l);
        if (m) { where = m[1].replace(/\\/g, "/") + ":" + m[2]; break; }
    }
    sites[where] = (sites[where] || 0) + 1;
    return real();
};

const terrain = {
    realm: "cold", heightAt() { return 0; }, normalAt(x, z, o) { return o.set(0, 1, 0); },
    edge01() { return 0; }, clampToPlayArea() {}, edgePush() { return { fx: 0, fz: 0 }; },
};
const scene = { add() {}, remove() {} };
const vis = {
    _slotInst: [], spawnUnit(i) { this._slotInst[i] = { tint: new Float32Array(4), state: new Float32Array(4) }; },
    spawn(i) { this.spawnUnit(i); }, free() {}, drive() {}, driveBolt() {}, driveClip() {}, update() {},
};
function world() {
    const registry = new DamageableRegistry();
    const character = new CharacterController(terrain);
    character.position.set(0, 0, 0);
    const enemies = new Enemies(scene, terrain, registry, character, combatData, null);
    enemies.attachVis(vis);
    return { registry, character, enemies };
}

// Two identical spawns in two identical worlds.
const a = world(), b = world();
const ia = a.enemies.spawn("rimeImp", 30, 0, 3);
const ib = b.enemies.spawn("rimeImp", 30, 0, 3);
const slotOf = (en, id) => { for (let i = 0; i < en.id.length; i++) if (en.alive[i] && en.id[i] === id) return i; return -1; };
const sa = slotOf(a.enemies, ia), sb = slotOf(b.enemies, ib);
const pick = (en, s) => ({ x: +en.x[s].toFixed(3), z: +en.z[s].toFixed(3), yaw: +en.yaw[s].toFixed(4),
    orbitR: +en.orbitR[s].toFixed(4), strafeDir: en.strafeDir[s], strafeT: +en.strafeT[s].toFixed(4) });
const A = pick(a.enemies, sa), B = pick(b.enemies, sb);
console.log("spawn A " + JSON.stringify(A));
console.log("spawn B " + JSON.stringify(B));
const differ = A.yaw !== B.yaw || A.orbitR !== B.orbitR || A.strafeT !== B.strafeT;

// The pack director over 20 s of game time (placement + stagger).
const w = world();
const enc = new Encounters(w.enemies, w.registry, w.character, combatData, { blips: [] });
for (let i = 0; i < 1200; i++) {
    w.registry.update(1 / 60);
    w.enemies.update(1 / 60);
    enc.update(1 / 60);
    w.registry.endFrame();
}
// combatData.enemyLevelFor with no roll (the documented platform-RNG fallback).
combatData.enemyLevelFor("cold", 5);

console.log("Math.random calls by first src frame: " + JSON.stringify(sites));
console.log("VERDICT " + (differ
    ? "NON-DETERMINISTIC: two identical enemies.spawn calls produced different yaw/orbit/strafe"
    : "identical spawns matched") + "; Math.random call sites hit: " + Object.keys(sites).length);
Math.random = real;
process.exit(0);
