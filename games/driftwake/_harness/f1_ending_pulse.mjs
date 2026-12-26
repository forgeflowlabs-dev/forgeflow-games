// f1_ending_pulse.mjs -- lane F1 proof for hunt lead 5 / QUEST §9.2 "all
// shrines pulsing". Same flow as _harness/hunt_ending_pulse.mjs (real
// ui/ending.js on a probe clock, real world/shrine.js, main.js frame order:
// shrine.update(0) then ending.drive()), with the F1 pulse uniform ADDED to
// the sampled shrine visual inputs, plus:
//   - the fragment seam is in the compiled shader string (uniform + term)
//   - the pulse is 0 before the ending and back to EXACTLY 0 after it
//   - drive() is allocation-free with the pulse running (heap delta)
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/f1_ending_pulse.mjs
import { installDom } from "./node_dom_shim.mjs";
const dom = installDom();
const THREE = await import("three");
const { registerShaders } = await import("../src/shaders/registry.js");
registerShaders();
const { bus } = await import("../src/quests/events.js");
const { initInput } = await import("../src/core/input.js");
const { S } = await import("../src/core/settings.js");
const { SpawnShrine } = await import("../src/world/shrine.js");
const { Ending, FLY_S, ECHO_LINE_S } = await import("../src/ui/ending.js");

const terrain = { heightAt() { return 0; }, normalAt(x, z, o) { return o.set(0, 1, 0); } };
const box = (v) => ({ value: v });
const uniforms = {
    sssStrength: box(1), sssRadius: box(1), glintIntensity: box(0.55), glintGrazing: box(1),
    uCameraPos: box(new THREE.Vector3()), uViewProj: box(new THREE.Matrix4()), uTime: box(0),
    uSunDir: box(new THREE.Vector3(0, 1, 0)), uSunColor: box(new THREE.Vector3(1, 1, 1)),
    uResolution: box(new THREE.Vector2(1, 1)),
};
const crystals = { scene: { add() {}, remove() {} }, shadows: { registerCaster() {}, makeCasterMaterial() { return { dispose() {} }; } }, material: { uniforms } };
initInput(dom.canvas, {});
const shrine = new SpawnShrine(terrain, crystals, 5.0, 5.5);
for (let i = 0; i < 400; i++) shrine.update(1 / 60);
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000);
const rig = { yaw: 0, camera, _first: false, pivotVel: new THREE.Vector3() };
const character = { position: new THREE.Vector3(9, 0, 5) };
const progression = { save() {} };
const ending = new Ending({ S, bus, rig, shrine, terrain, character, progression });
let clock = 0;
ending.now = () => clock;

const U = shrine.material.uniforms;
function sig() {
    const d = shrine.dataTex.image ? shrine.dataTex.image.data : shrine._texData;
    let h = 0;
    for (let i = 0; i < d.length; i++) h = (h * 31 + Math.round(d[i] * 1e4)) | 0;
    return {
        tint: shrine._tint.value.toArray().map((x) => +x.toFixed(4)),
        tintAmt: +shrine._tintAmt.value.toFixed(4),
        dataTexHash: h, texVersion: shrine.dataTex.version,
        sss: shrine._shading.sss.value, glint: shrine._shading.glint.value,
        pulse: U.uShrinePulse ? +U.uShrinePulse.value.toFixed(4) : "NO UNIFORM",
    };
}
const samples = [{ at: "before", ...sig() }];
ending.start();
for (let g = 0; g < 10 && ending.phase === "echo"; g++) { clock += ECHO_LINE_S * 1000 + 1; ending.tick(); }
if (ending.phase !== "flyover") { console.log("NOT RUN: ending never reached the flyover (phase " + ending.phase + ")"); process.exit(3); }
const fly = [];
for (const f of [0, 0.1, 0.25, 0.5, 0.75, 0.999]) {
    clock = ending._t + f * FLY_S * 1000;
    shrine.update(0);
    ending.drive();
    const s = { at: "flyover " + Math.round(f * 1000) / 10 + "% (phase " + ending.phase + ")", ...sig() };
    samples.push(s); fly.push(s.pulse);
}
// A dense 1.8 s window mid-flyover: the breath's range.
let lo = Infinity, hi = -Infinity;
for (let k = 0; k <= 108; k++) {
    clock = ending._t + 0.5 * FLY_S * 1000 + k * (1000 / 60);
    ending.drive();
    const v = U.uShrinePulse ? U.uShrinePulse.value : 0;
    if (v < lo) lo = v; if (v > hi) hi = v;
}
// Allocation: drive() with the pulse running — one 50k-call warm-up window
// (JIT tier-up allocates), then three steady 50k-call windows.
const tAlloc = clock;
function win(n) {
    globalThis.gc(); const a = process.memoryUsage().heapUsed;
    for (let k = 0; k < n; k++) { clock += 0.5; ending.drive(); }
    globalThis.gc(); return process.memoryUsage().heapUsed - a;
}
win(50000);
const steady = [win(50000), win(50000), win(50000)];
// Control: the same drive() with the pulse switched off (the pre-F1 path).
ending._pulsing = false; win(50000);
const control = [win(50000), win(50000), win(50000)];
ending._pulsing = true;
clock = tAlloc;
ending.skipAll();
samples.push({ at: "after skipAll (phase " + ending.phase + ")", ...sig() });
for (const s of samples) console.log(JSON.stringify(s));
const frag = shrine.material.fragmentShader;
const seam = /uniform float uShrinePulse;/.test(frag) && /color = color \* \(1\.0 \+ uShrinePulse\)/.test(frag);
console.log(JSON.stringify({ breath1p8s: { min: +lo.toFixed(4), max: +hi.toFixed(4) },
    seamInFragment: seam, driveSteadyHeapDelta_3x50k: steady, controlPulseOff_3x50k: control }));
const before = samples[0], after = samples[samples.length - 1];
const pulsed = fly.filter((v) => typeof v === "number" && v > 0).length;
const ok = before.pulse === 0 && after.pulse === 0 && pulsed >= 4 && hi > 0.9 && lo < 0.1 && seam &&
    Math.max(...steady) < 50000;   // < 1 byte per drive() call: no per-frame object
console.log("VERDICT " + (ok
    ? "PULSING: every shrine's pulse uniform breathes " + lo.toFixed(2) + ".." + hi.toFixed(2) +
      " through the flyover (" + pulsed + " of " + fly.length + " samples > 0), 0 before, exactly 0 after"
    : "NOT PULSING (before " + before.pulse + ", after " + after.pulse + ", samples>0 " + pulsed + ", seam " + seam + ")"));
process.exit(ok ? 0 : 1);
