// f3_rng_stats.mjs -- lane F3 proof that replacing Math.random with the
// core/rng.js streams (a) makes identical inputs identical, (b) keeps every
// call site's distribution statistically the same as the platform RNG it
// replaced, and (c) keeps different units' streams independent.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f3_rng_stats.mjs
//
// REAL: core/rng.js, combat/enemies.js (spawn), combat/encounters.js (the pack
// director, 2 identical worlds x 60 s), combat/combatData.js (enemyLevelFor
// fallback roll). STUB: flat terrain, GPU vis (same stubs as hunt_random.mjs).
// CONTROL: the same formulas fed by Math.random (the pre-fix behaviour), same N.
globalThis.document = globalThis.document || { getElementById: () => null };
await import("three");
const { registerShaders } = await import("../src/shaders/registry.js");
registerShaders();
const { CharacterController } = await import("../src/character/controller.js");
const { DamageableRegistry } = await import("../src/combat/damageable.js");
const combatData = await import("../src/combat/combatData.js");
const { Enemies } = await import("../src/combat/enemies.js");
const { Encounters } = await import("../src/combat/encounters.js");
const { rngNext, rngSeed } = await import("../src/core/rng.js");

let platformCalls = 0;
const realRandom = Math.random;
Math.random = function () {
    // count only calls whose first non-harness frame is GAME source (three.js's
    // own generateUUID also draws Math.random and is not game source)
    const st = (new Error().stack || "").split("\n").slice(1);
    for (const l of st) {
        if (/[\\/]driftwake[\\/]src[\\/]/.test(l)) { platformCalls++; break; }
        if (/three/.test(l)) break;
    }
    return realRandom();
};

const terrain = {
    realm: "cold", heightAt() { return 0; }, normalAt(x, z, o) { return o.set(0, 1, 0); },
    edge01() { return 0; }, clampToPlayArea() {}, edgePush() { return { fx: 0, fz: 0 }; },
};
const scene = { add() {}, remove() {} };
const mkVis = () => ({
    _slotInst: [], spawnUnit(i) { this._slotInst[i] = { tint: new Float32Array(4), state: new Float32Array(4) }; },
    spawn(i) { this.spawnUnit(i); }, free() {}, drive() {}, driveBolt() {}, driveClip() {}, update() {},
});
function world() {
    const registry = new DamageableRegistry();
    const character = new CharacterController(terrain);
    character.position.set(0, 0, 0);
    const enemies = new Enemies(scene, terrain, registry, character, combatData, null);
    enemies.attachVis(mkVis());
    return { registry, character, enemies };
}

// ---------------------------------------------------------------- stats
const N = 20000, B = 10;
function stats(arr, lo, hi) {
    let m = 0;
    for (const v of arr) m += v;
    m /= arr.length;
    let v2 = 0;
    for (const v of arr) v2 += (v - m) * (v - m);
    v2 /= arr.length;
    const cnt = new Array(B).fill(0);
    for (const v of arr) { let b = Math.floor((v - lo) / (hi - lo) * B); if (b >= B) b = B - 1; if (b < 0) b = 0; cnt[b]++; }
    const e = arr.length / B;
    let chi = 0;
    for (const c of cnt) chi += (c - e) * (c - e) / e;
    let mn = Infinity, mx = -Infinity;
    for (const v of arr) { if (v < mn) mn = v; if (v > mx) mx = v; }
    return { mean: +m.toFixed(4), var: +v2.toFixed(4), min: +mn.toFixed(4), max: +mx.toFixed(4), chi2_9df: +chi.toFixed(2) };
}
// Uniform(lo,hi): mean (lo+hi)/2, var (hi-lo)^2/12. chi2 9 df: p=0.001 critical 27.88.
const CHI_CRIT = 27.88;
const uni = (lo, hi) => ({ mean: +((lo + hi) / 2).toFixed(4), var: +(((hi - lo) ** 2) / 12).toFixed(4) });

// (b) per-site distributions on the REAL spawn path, N spawns in one world.
const w = world();
const yaw = [], orbit = [], sdir = [], strafeT = [];
for (let n = 0; n < N; n++) {
    const x = 30 + (n % 97) * 0.37, z = -5 + (n % 89) * 0.41;
    const id = w.enemies.spawn("rimeImp", x, z, 10);
    let s = -1;
    for (let i = 0; i < w.enemies.id.length; i++) if (w.enemies.alive[i] && w.enemies.id[i] === id) { s = i; break; }
    yaw.push(w.enemies.yaw[s]); orbit.push(w.enemies.orbitR[s]);
    sdir.push(w.enemies.strafeDir[s]); strafeT.push(w.enemies.strafeT[s]);
    w.enemies.despawn(id);
}
const ctrl = { yaw: [], orbit: [], sdir: [], strafeT: [] };
for (let n = 0; n < N; n++) {
    ctrl.yaw.push(realRandom() * Math.PI * 2); ctrl.orbit.push(4 + realRandom() * 4);
    ctrl.sdir.push(realRandom() < 0.5 ? -1 : 1); ctrl.strafeT.push(2 + realRandom() * 2);
}
const frac = (a) => +(a.filter((v) => v > 0).length / a.length).toFixed(4);
const site = {
    yaw: { expect: uni(0, Math.PI * 2), rng: stats(yaw, 0, Math.PI * 2), platform: stats(ctrl.yaw, 0, Math.PI * 2) },
    orbitR: { expect: uni(4, 8), rng: stats(orbit, 4, 8), platform: stats(ctrl.orbit, 4, 8) },
    strafeT: { expect: uni(2, 4), rng: stats(strafeT, 2, 4), platform: stats(ctrl.strafeT, 2, 4) },
    strafeDirPlusFrac: { expect: 0.5, rng: frac(sdir), platform: frac(ctrl.sdir) },
};
for (const k of Object.keys(site)) console.log("site " + k + " " + JSON.stringify(site[k]));

// Raw stream: uniformity + lag-1 serial correlation, and cross-unit
// independence (draw k of consecutive ids, the worst case for a seeded hash).
const st = new Uint32Array(1); st[0] = rngSeed(1, 2, 3, 4);
const raw = []; for (let n = 0; n < 200000; n++) raw.push(rngNext(st, 0));
function corr(a, b) {
    let ma = 0, mb = 0; for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
    ma /= a.length; mb /= b.length;
    let c = 0, va = 0, vb = 0;
    for (let i = 0; i < a.length; i++) { c += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; }
    return +(c / Math.sqrt(va * vb)).toFixed(4);
}
const lag1 = corr(raw.slice(0, -1), raw.slice(1));
const s2 = new Uint32Array(2);
const first = [], next = [];
for (let id = 1; id <= N; id++) {
    s2[0] = rngSeed(id, 0, 480, 0); s2[1] = rngSeed(id + 1, 0, 480, 0);
    first.push(rngNext(s2, 0)); next.push(rngNext(s2, 1));
}
const crossId = corr(first, next);
const rawStats = stats(raw, 0, 1);
console.log("stream " + JSON.stringify({ raw: rawStats, lag1Corr: lag1, consecutiveIdCorr: crossId }));

// Level roll fallback (combatData.enemyLevelFor, no roll): -1/0/+1 at 25/50/25.
const off = { "-1": 0, "0": 0, "1": 0 };
for (let n = 0; n < N; n++) off[String(combatData.enemyLevelFor("cold", 5) - 5)]++;
const offFrac = { "-1": +(off["-1"] / N).toFixed(4), "0": +(off["0"] / N).toFixed(4), "1": +(off["1"] / N).toFixed(4) };
console.log("levelRoll fallback " + JSON.stringify(offFrac) + " expect {-1:0.25,0:0.5,1:0.25}");

// (a) director determinism: two identical worlds x 60 s of frames.
function runDirector(frames) {
    const ww = world();
    const enc = new Encounters(ww.enemies, ww.registry, ww.character, combatData, { blips: [] });
    for (let i = 0; i < frames; i++) {
        ww.character.position.x += 0.2;            // travel so roams re-anchor
        ww.registry.update(1 / 60);
        ww.enemies.update(1 / 60);
        enc.update(1 / 60);
        ww.registry.endFrame();
    }
    const live = [];
    for (let i = 0; i < ww.enemies.id.length; i++) {
        if (!ww.enemies.alive[i]) continue;
        live.push([ww.enemies.id[i], ww.enemies.level[i], +ww.enemies.x[i].toFixed(3), +ww.enemies.z[i].toFixed(3),
            +ww.enemies.yaw[i].toFixed(4), ww.enemies.state[i]]);
    }
    const rh = enc.rhythm;
    return { packs: enc.packsSpawned, live, bearing: Array.from(rh.bearing.slice(0, rh.n)).map((v) => +v.toFixed(4)),
        comp: rh.comp.slice(0, rh.n) };
}
const d1 = runDirector(3600), d2 = runDirector(3600);
const same = JSON.stringify(d1) === JSON.stringify(d2);
console.log("director A " + JSON.stringify({ packs: d1.packs, live: d1.live.length, firstLive: d1.live[0] || null }));
console.log("director B " + JSON.stringify({ packs: d2.packs, live: d2.live.length, firstLive: d2.live[0] || null }));

const distOk = ["yaw", "orbitR", "strafeT"].every((k) =>
    site[k].rng.chi2_9df < CHI_CRIT &&
    Math.abs(site[k].rng.mean - site[k].expect.mean) < 0.02 * (site[k].expect.mean || 1) &&
    Math.abs(site[k].rng.var - site[k].expect.var) < 0.04 * site[k].expect.var) &&
    Math.abs(site.strafeDirPlusFrac.rng - 0.5) < 0.015 &&
    rawStats.chi2_9df < CHI_CRIT && Math.abs(lag1) < 0.01 && Math.abs(crossId) < 0.03 &&
    Math.abs(offFrac["0"] - 0.5) < 0.015 && Math.abs(offFrac["-1"] - 0.25) < 0.015;
console.log("platform Math.random calls during all of the above (excl. control): " + platformCalls);
console.log("VERDICT " + (same && distOk && platformCalls === 0 && d1.packs > 0
    ? "PASS: two identical 60 s director worlds identical (" + d1.packs + " packs); every site's distribution matches uniform (chi2<" + CHI_CRIT + "); 0 platform RNG calls"
    : "FAIL: same=" + same + " distOk=" + distOk + " platformCalls=" + platformCalls + " packs=" + d1.packs));
Math.random = realRandom;
process.exit(0);
