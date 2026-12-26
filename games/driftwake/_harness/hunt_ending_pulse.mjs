// hunt_ending_pulse.mjs -- lane HUNT repro for lead 5: QUEST_DESIGN §9.2
// "a 25-35 s camera flyover rising from the shrine over the realm, the sky
// warming, ALL SHRINES PULSING" -- nothing makes the shrines pulse.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/hunt_ending_pulse.mjs
//
// REAL: ui/ending.js (start, drive, tick on a probe-controlled clock),
// world/shrine.js (every per-frame visual input it owns: the tint pair, the
// data texture, the shared shading knobs), quests/events.js, core/input.js.
// STUB: the DOM (node_dom_shim), flat terrain, GPU-side crystal uniforms.
// Samples every shrine visual input before the ending and at 0/25/50/75/100%
// of the flyover (main.js order: shrine.update(0) -- time is frozen -- then
// ending.drive()). A pulse would have to change at least one of them.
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
const { readFileSync } = await import("node:fs");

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
for (let i = 0; i < 400; i++) shrine.update(1 / 60);   // boot growth settles
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000);
const rig = { yaw: 0, camera, _first: false, pivotVel: new THREE.Vector3() };
const character = { position: new THREE.Vector3(9, 0, 5) };
const progression = { save() {} };
const ending = new Ending({ S, bus, rig, shrine, terrain, character, progression });
let clock = 0;
ending.now = () => clock;

function sig() {
    const d = shrine.dataTex.image ? shrine.dataTex.image.data : shrine._texData;
    let h = 0;
    for (let i = 0; i < d.length; i++) h = (h * 31 + Math.round(d[i] * 1e4)) | 0;
    return {
        tint: shrine._tint.value.toArray().map((x) => +x.toFixed(4)),
        tintAmt: +shrine._tintAmt.value.toFixed(4),
        dataTexHash: h, texVersion: shrine.dataTex.version,
        sss: shrine._shading.sss.value, glint: shrine._shading.glint.value,
    };
}
const samples = [{ at: "before", ...sig() }];
ending.start();
for (let g = 0; g < 10 && ending.phase === "echo"; g++) { clock += ECHO_LINE_S * 1000 + 1; ending.tick(); }
if (ending.phase !== "flyover") { console.log("NOT RUN: ending never reached the flyover (phase " + ending.phase + ")"); process.exit(3); }
for (const f of [0, 0.25, 0.5, 0.75, 0.999]) {
    clock = ending._t + f * FLY_S * 1000;
    shrine.update(0);                       // S.freezeTime: dt 0 (main.js:1105)
    ending.drive();
    samples.push({ at: "flyover " + Math.round(f * 100) + "% (phase " + ending.phase + ")", ...sig() });
}
for (const s of samples) console.log(JSON.stringify(s));
const changed = samples.some((s) => JSON.stringify({ ...s, at: 0 }) !== JSON.stringify({ ...samples[0], at: 0 }));
const shrineSrc = readFileSync(new URL("../src/world/shrine.js", import.meta.url), "utf8");
console.log("grep -ci pulse src/world/shrine.js -> " + (shrineSrc.match(/pulse/gi) || []).length);
console.log("VERDICT " + (changed ? "shrine visuals change during the flyover"
    : "NOT IMPLEMENTED: no shrine visual input changes across the whole flyover (QUEST §9.2 'all shrines pulsing')"));
ending.skipAll();
process.exit(0);
