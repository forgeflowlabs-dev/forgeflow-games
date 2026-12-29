// qa_m9judge_node.mjs -- lane JUDGE (M9): what the last look at the whole game changed.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_m9judge_node.mjs
// DW_ROOT=<another copy of the game> runs the same checks on that source.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { installDom } from "./node_dom_shim.mjs";

const ROOT = process.env.DW_ROOT || join(dirname(fileURLToPath(import.meta.url)), "..");
installDom();
const get = (p) => import(pathToFileURL(join(ROOT, "src", p)).href);
const text = (p) => readFileSync(join(ROOT, p), "utf8");
let bad = 0;
async function check(name, fn) {
    let ok = false, d;
    try { [ok, d] = await fn(); } catch (e) { d = "threw: " + String(e && e.message).slice(0, 160); }
    if (!ok) bad++;
    console.log((ok ? "PASS " : "FAIL ") + name + "  " + JSON.stringify(d === undefined ? "" : d));
}

// ---- a kindling ring
const ring = async (seconds) => {
    const { Acts } = await get("quests/journeysActs.js");
    const c = { position: { x: 0, y: 0, z: 60 }, velocity: { x: 0, z: 0 }, speed: 0, facing: 0 };
    const A = new Acts({ character: c, terrain: { heightAt: () => 0 }, enemies: null, registry: null, progression: null }, () => {});
    A.start({ kind: "hold", realm: "cold", stops: [{ x: 0, z: 60 }], seconds, foes: false });
    for (let i = 0; i < 60; i++) A.update(1 / 60);
    return { A, c };
};
await check("K1 a foe that falls by the ring shortens the wait", async () => {
    const { A } = await ring(58), m = A.meter, hit = A.felled(5, 70);
    return [hit && A.phase === "live" && (A.meter - m) * 58 > 3, { from: +m.toFixed(3), to: +A.meter.toFixed(3) }];
});
await check("K2 one that falls far off, or with nobody in the ring, does not", async () => {
    const { A, c } = await ring(58), far = A.felled(200, 60);
    c.position.x = 30; A.update(1 / 60);
    const out = A.felled(5, 60);
    return [far === false && out === false, { far, out }];
});
await check("K3 kills give half of it at most: the rest is standing by it", async () => {
    const { A } = await ring(58), m = A.meter;
    for (let i = 0; i < 40; i++) A.felled(5, 60);
    A.update(1 / 60);
    return [A.phase === "live" && A.meter - m > 0.45 && A.meter - m < 0.52, { phase: A.phase, gave: +(A.meter - m).toFixed(3) }];
});
await check("K4 the game tells the ring about every kill, and the panel says so", async () => {
    const { ACT_PANEL } = await get("quests/journeysText.js");
    return [/"enemy:killed"[^\n]*felled/.test(text("src/quests/journeys.js")) && /foe/i.test(ACT_PANEL.hold.help), ACT_PANEL.hold.help];
});

// ---- the look
await check("L1 the wake takes its colour from the realm", () => {
    const s = text("src/shaders/wake.glsl.js"), v = text("src/vfx/surfWake.js");
    return [/uSssShallow/.test(s) && /uSssDeep/.test(s) && /uniform vec3 uWakeCave/.test(s) && /uWakeCave[\s\S]{0,80}caveTint|caveTint[\s\S]{0,80}uWakeCave/.test(v), ""];
});
await check("L2 loose blocks and arena stones thin out before the eye, in the depth pass too", () => {
    const l = text("src/shaders/landmark.glsl.js"), a = text("src/shaders/arenaProps.glsl.js"), miss = [];
    if (!/shadowIGN\(gl_FragCoord\.xy\)\s*>=\s*smoothstep\([^)]*\)|shadowIGN\(gl_FragCoord\.xy\)\s*>=\s*smoothstep/.test(l)) miss.push("landmark");
    if (!/shadowIGN\(gl_FragCoord\.xy\)\s*>=\s*smoothstep/.test(a)) miss.push("arena");
    for (const f of ["landmarks", "wondersField", "wondersProps", "arenaProps"]) if (!/fragmentSource:\s*landmarkPrepassFragment/.test(text("src/world/" + f + ".js"))) miss.push(f);
    return [!miss.length, miss];
});
await check("L3 the rider stands easy when nothing is near", () => {
    const m = text("src/main.js"), c = text("src/character/meshChar.js"), k = text("src/cinema/cast.js");
    return [/meshChar\.calm\s*=/.test(m) && /easeArms\(/.test(c) && /easeRider\(mc\)/.test(k), ""];
});
await check("L4 the boot title leaves before the menu's title comes", () => [/#boot\.gone \.boot-inner\s*\{[^}]*opacity:\s*0/.test(text("index.html")), ""]);

// ---- a story card
await check("C1 a story card waits for the end of a race or an errand on the clock", async () => {
    const { StoryCards } = await get("ui/storyCards.js").then((m) => ({ StoryCards: m.StoryCards || m.default || Object.values(m).find((f) => typeof f === "function" && f.prototype && f.prototype._racing) }));
    const racing = (trials, acts) => StoryCards.prototype._racing.call({ trials, quests: { journeys: { acts } }, ctx: { trials, quests: { journeys: { acts } } }, d: { trials, quests: { journeys: { acts } } } });
    const r = [racing({ activeIdx: 2 }, null), racing({ activeIdx: -1 }, { on: true, phase: "live" }), racing({ activeIdx: -1 }, { on: true, phase: "wait" }), racing({ activeIdx: -1 }, { on: false, phase: "live" })];
    return [r[0] && r[1] && !r[2] && !r[3], r];
});

// ---- how a body falls
await check("F1 a fall begins where the body stands and ends on the ground", async () => {
    const THREE = await import("three");
    const { groundFall } = await get("combat/meshEnemies.js");
    const root = new THREE.Group(), hips = new THREE.Bone(); hips.name = "mixamorigHips"; root.add(hips); root.updateMatrixWorld(true);
    // As shipped in 61_v3_cold_frost_golem: 0.502 above the stand, 0.447 below it at the end.
    const track = (ys) => new THREE.VectorKeyframeTrack("mixamorigHips.position", ys.map((_, i) => i), ys.flatMap((y) => [0, y, 0]));
    const fall = new THREE.AnimationClip("death", 2, [track([0.502, 0.4, -0.2, -0.447])]), idle = new THREE.AnimationClip("idle", 1, [track([0, 0.01])]);
    const did = groundFall(fall, idle, root, -0.93, 1.42), v = fall.tracks[0].values;
    return [did && Math.abs(v[1]) < 1e-3 && Math.abs(v[10] - (-0.93 + 0.142)) < 1e-3 && v[4] < v[1] && v[7] < v[4], [v[1], v[4], v[7], v[10]].map((q) => +q.toFixed(3))];
});
await check("F2 every enemy body's fall is mended as it is loaded", () => [/groundFall\(named\(CL_DEATH\), named\(CL_IDLE\)/.test(text("src/combat/meshEnemies.js")), ""]);
await check("F3 a falling Warden is framed by his own height, and the rider does not stand in front", () => {
    const s = text("src/cinema/shots.js"), f = s.slice(s.indexOf("function fall(D, p)"));
    return [/E\.units\[E\.unitOf\[i\]\]\.height/.test(f) && /tall \* 2\.3/.test(f) && /< clear\) a0 = his/.test(f), ""];
});

// ---- old news
await check("T1 a quest banner broken off early grows old in the queue and does not come back minutes later", async () => {
    const { Toasts } = await get("ui/toasts.js").then((m) => ({ Toasts: Object.values(m).find((f) => typeof f === "function" && f.prototype && f.prototype._showBanner) }));
    const parts = {}, H = {};
    const stage = { open: true, holder: null, held: 0, combat: false, now: "", add: (p) => { parts[p.name] = p; }, on(n) { return this.now === n; } };
    const T = new Toasts({ stage, bus: { on: (n, f) => { H[n] = f; return () => {}; }, emit() {} } });
    H["quest:complete"]({ title: "The Breaking", xp: 5 });
    stage.now = "banner"; for (let i = 0; i < 30; i++) T.update(1 / 60);
    const up = T._bT > 0;
    stage.now = "boss"; parts.banner.broken();
    const kept = parts.banner.wants();
    for (let i = 0; i < 60 * 90; i++) T.update(1 / 60);
    return [up && kept && !parts.banner.wants(), { up, kept, after90s: parts.banner.wants() }];
});

// ---- found by playing the Deep Calls: a Warden rose while the last act's pieces were still sinking
await check("D1 a Warden rising right after a set-piece does not stop the game", async () => {
    const { ActProps } = await get("quests/journeysProps.js");
    const P = Object.create(ActProps.prototype), at = [];
    Object.assign(P, { terrain: { heightAt: () => 2 }, mesh: { visible: true }, kind: "leap", _t: 0, _gone: 0, _depth: [], _own: null,
        _a: new Float32Array(400), _b: new Float32Array(400), _k: new Float32Array(100), geo: null });
    P._row = (i, x, y, z) => { if (i === 0) at.push(+y.toFixed(2)); }; P._rows = {};
    const acts = { on: true, kind: "leap", realm: "cold", marks: new Float32Array(600).fill(1), have: 0 };
    P.update(1 / 60, acts); acts.on = false;
    const idle = { on: false, kind: "", stops: [] };          // journeys.js hands this in while a boss has the stage
    let n = 0; for (; n < 1200 && P.kind; n++) P.update(1 / 60, idle);
    return [at.length > 60 && at[at.length - 1] < at[0] - 3 && P.kind === "", { frames: at.length, from: at[0], to: at[at.length - 1] }];
});

// ---- found in the ending: the world is held and the rider, stopped on the board, turned over and over
await check("B1 a rider on the board keeps his pose while the world is held", async () => {
    const THREE = await import("three");
    const m = await get("character/meshChar.js"), C = Object.values(m).find((f) => typeof f === "function" && f.prototype && f.prototype._applySurfPose);
    const o = Object.create(C.prototype); let poses = 0; const nop = () => {};
    o._step = nop; o._emitFootfalls = nop; o._applySurfPose = () => { poses++; };
    Object.assign(o, { mesh: { skeleton: { update: nop } }, mixer: { update: nop }, cape: { update: nop }, root: new THREE.Group(), pose: { attackPitch: 0 }, _footY: 0,
        controller: { surf: 1, airborne: false, position: new THREE.Vector3(), facing: 0, lean: 0, speed: 0 }, _uWakeGlow: { value: 0 },
        _groundPose: 1, _armB: [], _armQ: [], _armWas: [], _still: 0, _idleVarW: 0, _weights: new Float32Array(40), _state: -1, _idleT: 0 });
    for (let i = 0; i < 60; i++) o.update(0);
    const held = poses; for (let i = 0; i < 60; i++) o.update(1 / 60);
    return [held === 0 && poses === 60, { held, moving: poses }];
});
console.log(bad ? "FAILED " + bad : "ALL GREEN");
process.exit(bad ? 1 : 0);
