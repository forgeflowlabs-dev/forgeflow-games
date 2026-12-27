// qa_story_node.mjs -- lane STORY: the stage, the lessons, the cards, the
// chapters, the Wardens' words, headless.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_story_node.mjs
//
// The world is qa_wiring_node.mjs's: main.js's own [MEANING LAYER] blocks run
// as written over real game modules (real quests, progression, caches, trials,
// bounties, controller, input) and the DOM shim. STUBBED: GPU objects, the
// camera rig, the FFG shell and the boss director (state / kind / phase /
// level floors are set by the checks). Exit 0 only if every check passes.
import * as THREE from "three";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { installDom, Element } from "./node_dom_shim.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..", "src");
const HDIR = join(HERE, "_wa_heights");
if (!existsSync(join(HDIR, "meta.json"))) {
    console.log("FAIL real heightfields missing — run: python _harness/qa_wa_hbake.py");
    process.exit(2);
}
const MAIN = readFileSync(join(SRC, "main.js"), "utf8");
// The DOM shim BEFORE any game module is imported (core/loading.js reads
// document ids at import time).
const dom = installDom();
globalThis.innerWidth = 1280;
globalThis.innerHeight = 720;
globalThis.devicePixelRatio = 1;

const RESULTS = [];
function check(name, ok, detail) {
    RESULTS.push([name, !!ok]);
    console.log((ok ? "PASS " : "FAIL ") + name + "  " + JSON.stringify(detail === undefined ? "" : detail));
}
const r1 = (v) => Math.round(v * 10) / 10;

// ================================================================ source regions
/** Text between the first line containing `startMark` (exclusive) and the
 *  next line containing `endMark` after it (exclusive). */
function region(startMark, endMark, from) {
    const a = MAIN.indexOf(startMark, from || 0);
    if (a < 0) return null;
    const a2 = MAIN.indexOf("\n", a) + 1;
    const b = MAIN.indexOf(endMark, a2);
    if (b < 0) return null;
    const b2 = MAIN.lastIndexOf("\n", b) + 1;
    return { text: MAIN.slice(a2, b2), start: a, end: b };
}
const R = {
    imports: region("[MEANING LAYER] imports BEGIN", "[MEANING LAYER] imports END"),
    construction: region("[MEANING LAYER] construction", "[MEANING LAYER] END"),
    worldRealm: region("[MEANING LAYER] lane W: world activities", "[MEANING LAYER] END"),
    realmPost: region("[MEANING LAYER] the realm is now in force", "[MEANING LAYER] END"),
    logic: region("[MEANING LAYER] frame: logic", "[MEANING LAYER] END"),
    ui: region("[MEANING LAYER] frame: the UI", "[MEANING LAYER] END"),
};
const SHOP_LINE = "if (mctx.shop) mctx.shop.setRealm(token);";
const missingRegions = Object.keys(R).filter((k) => !R[k]);
if (missingRegions.length) process.exit(1);

// ------------------------------------------------------------- imports, real
const IMPORTS = [];   // {local, exported, path}
for (const m of R.imports.text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    for (const part of m[1].split(",").map((s) => s.trim()).filter(Boolean)) {
        const mm = part.match(/^(\w+)(?:\s+as\s+(\w+))?$/);
        IMPORTS.push({ exported: mm[1], local: mm[2] || mm[1], path: m[2] });
    }
}
const BIND = {};
const importErr = [];
for (const im of IMPORTS) {
    try {
        const mod = await import(pathToFileURL(join(SRC, im.path)).href);
        if (!(im.exported in mod)) importErr.push(im.path + " has no export " + im.exported);
        else BIND[im.local] = mod[im.exported];
    } catch (e) {
        importErr.push(im.path + ": " + String(e && e.message || e).slice(0, 160));
    }
}
// ============================================================ static wiring
// The classes the block imports, and the variable each is constructed into.
const CLASSES = IMPORTS.filter((i) => /^[A-Z]/.test(i.local)).map((i) => i.local);
const ctorVar = {};
for (const m of R.construction.text.matchAll(/const\s+(\w+)\s*=\s*new\s+(\w+)\s*\(\s*mctx\s*\)/g)) ctorVar[m[2]] = m[1];
const frameBody = (() => {
    const a = MAIN.indexOf("function frame() {");
    const b = MAIN.indexOf("function startShell()");
    return a > 0 && b > a ? MAIN.slice(a, b) : "";
})();
const vars = Object.values(ctorVar);
// ================================================================ the Node world
{   // descendant selectors, as qa_ui_node.mjs adds them
    const qsa = Element.prototype.querySelectorAll;
    Element.prototype.querySelectorAll = function (sel) {
        const groups = sel.split(",").map((s) => s.trim());
        const out = [];
        for (const g of groups) {
            const parts = g.split(/\s+/);
            let set = qsa.call(this, parts[0]);
            for (let i = 1; i < parts.length; i++) {
                const next = [];
                for (const el of set) for (const c of qsa.call(el, parts[i])) if (next.indexOf(c) < 0) next.push(c);
                set = next;
            }
            for (const el of set) if (out.indexOf(el) < 0) out.push(el);
        }
        return out;
    };
    Element.prototype.querySelector = function (sel) { return this.querySelectorAll(sel)[0] || null; };
}
const make2d = () => ({
    fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "",
    clearRect() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {},
    fill() {}, stroke() {}, save() {}, restore() {}, translate() {}, rotate() {}, fillText() {}, strokeText() {}, putImageData() {},
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
});
Element.prototype.getContext = function () { return this._g2d || (this._g2d = make2d()); };

const META = JSON.parse(readFileSync(join(HDIR, "meta.json"), "utf8"));
const HEIGHTS = {};
for (const r of ["cold", "sand", "ash"]) {
    const b = readFileSync(join(HDIR, r + ".f32"));
    HEIGHTS[r] = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
const { Heightfield } = await import("../src/terrain/heightfield.js");
const { registerShaders } = await import("../src/shaders/registry.js");
registerShaders();
const { STORY } = await import("../src/quests/storyText.js");
const IN = await import("../src/core/input.js");
const { input, initInput, endFrame, pollInput } = IN;
const { S, set } = await import("../src/core/settings.js");
const { CharacterController } = await import("../src/character/controller.js");
const { DamageableRegistry } = await import("../src/combat/damageable.js");
const combatData = await import("../src/combat/combatData.js");
const { Enemies } = await import("../src/combat/enemies.js");
const { Progression } = await import("../src/progression/progression.js");
const { SpawnShrine } = await import("../src/world/shrine.js");
const { Landmarks } = await import("../src/world/landmarks.js");
const realms = await import("../src/world/realms.js");
const { Hud } = await import("../src/ui/hud.js");
const { Minimap } = await import("../src/ui/minimap.js");

const hf = Object.create(Heightfield.prototype);
hf.origin = new THREE.Vector2(META.cold.originX, META.cold.originZ);
hf.size = META.cold.size;
hf.cpuRes = META.cold.res;
hf.cpuTexel = META.cold.texel;
hf.heightCPU = HEIGHTS.cold;
const terrain = {
    realm: "cold", bakes: 1, playRadius: 620,
    get rebakeCount() { return this.bakes; },
    use(t) { this.realm = t; hf.heightCPU = HEIGHTS[t]; this.bakes++; },
    heightAt: (x, z) => hf.heightAt(x, z),
    normalAt: (x, z, out) => hf.normalAt(x, z, out),
    edge01: (x, z) => hf.edge01(x, z),
    clampToPlayArea: (v) => hf.clampToPlayArea(v),
    edgePush: (x, z) => hf.edgePush(x, z),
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
const camera = new THREE.PerspectiveCamera(58.4, 16 / 9, 0.1, 3000);
const rig = {
    yaw: 0, roll: 0, _first: false, pivotVel: new THREE.Vector3(), camera,
    getFlatForward(out) { return out.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw)); },
    getFlatRight(out) { return out.set(Math.cos(this.yaw), 0, Math.sin(this.yaw)); },
    addTrauma() {},
};
function placeCamera(c) {
    const fx = Math.sin(rig.yaw), fz = -Math.cos(rig.yaw);
    camera.position.set(c.position.x - fx * 6, c.position.y + 2.4, c.position.z - fz * 6);
    camera.lookAt(c.position.x + fx * 10, c.position.y + 1.2, c.position.z + fz * 10);
    camera.updateMatrixWorld(true);
}
const vis = {
    _slotInst: [],
    spawnUnit(i) { this._slotInst[i] = { tint: new Float32Array([1, 1, 1, 0]), state: new Float32Array(4) }; },
    spawn(i) { this.spawnUnit(i); }, free(i) { this._slotInst[i] = null; },
    drive() {}, driveBolt() {}, driveClip() {}, update() {},
};
const wake = { wakeUniforms: { uWakeAlbedo: { value: new Float32Array([0.895, 0.920, 0.965]) } }, applyRealm() {} };

// main.js's own objects, built the way main.js builds them (constructor args
// copied from main.js) -- the stand-ins are named in the header.
// The page control bar (game_controls.js) binds M = mute on a window keydown
// listener registered BEFORE initInput — modelled exactly so (bubble phase).
let barMutes = 0;
window.addEventListener("keydown", (e) => { if (e.code === "KeyM") barMutes++; });
initInput(dom.canvas, { onToggleOverlay: () => {} });
const SHELL = { phase: "menu" };
globalThis.FFG = { shell: SHELL };
const registry = new DamageableRegistry();
const character = new CharacterController(terrain);
character.position.set(0, terrain.heightAt(0, 0), 0);
const shrine = new SpawnShrine(terrain, crystals, 5.0, 5.5);
const landmarks = new Landmarks(terrain, crystals, shrine);
const enemies = new Enemies(scene, terrain, registry, character, combatData, null);
enemies.attachVis(vis);
const overlay = { visible: false };
const hud = new Hud(character);
hud.attach({ overlay });
const minimap = new Minimap(character, terrain);
minimap.attach({ overlay });
const progression = new Progression(character, registry, null);
shrine.register(progression);
enemies.progression = progression;
progression.graceUntil = 1e9;
const spells = { crystals };           // stand-in: no GPU spell system in Node
const spellHits = null;                 // stand-in (Modifiers falls back)
const encounters = null, portal = null, sky = null, motes = null;
const gateCalls = [];
// The director's surface the story layer reads; the checks drive it.
const FLOOR = { cold: { mini: 6, realm: 8 }, sand: { mini: 12, realm: 16 }, ash: { mini: 21, realm: 26 } };
const bossEncounters = {
    state: "idle", questGate: null, kind: null, phase: 1, ax: 0, az: 0, _recall: 0,
    armedArena: () => false,
    levelFloor: (k) => FLOOR[progression.realm][k],
    meetsFloor: (k) => progression.level >= FLOOR[progression.realm][k],
};

// ---- the transplant: main.js's construction block + composed frame + enterRealm
const DRIVE_LINE = "ending.drive();";
const MODS_LINE = "mods.update(dt);";
const PARAMS = ["scene", "terrain", "character", "rig", "spells", "spellHits", "registry", "enemies", "encounters",
    "bossEncounters", "portal", "shrine", "landmarks", "progression", "realms", "input", "S", "set", "questBus",
    "sky", "shadows", "overlay", "hud", "minimap", "motes", "wake", "pollInput", "endFrame", "__placeCamera", "weather", "depthPass",
    ...CLASSES];
const BODY = `"use strict";
let realmToken = "cold";
const mctx = {};
const __realmEmits = [];
async function enterRealm(name) {
    const token = name;
    terrain.use(token);                       // Node stand-in for terrain/sky/weather application
    ${SHOP_LINE}
    landmarks.setRealm(token);
${R.worldRealm.text}
    await Promise.resolve();                  // stand-in for "await sky.solve();"
    realmToken = token;
${R.realmPost.text}
    return token;
}
${R.construction.text}
function frame(dt) {
    pollInput();
    character.update(dt, rig);
    __placeCamera(character);
    ${DRIVE_LINE}
    registry.update(dt);
    ${MODS_LINE}
    shrine.update(dt);
    landmarks.update(dt);
    enemies.update(dt);
    progression.update(dt);
${R.logic.text}
${R.ui.text}
    hud.update();
    minimap.update();
    registry.endFrame();
    endFrame();
}
function warm() {
    const wx = character.position.x + 6, wz = character.position.z + 6;
    caches.warmUpSeed(wx, wz);
    trials.warmUpSeed(wx + 4, wz);
    beacon.warmUpSeed(wx, wz);
    const seeded = [caches.mesh.visible, caches.glintMesh.visible, trials.mesh.visible, beacon.mesh.visible];
    caches.finishWarmUp();
    trials.finishWarmUp();
    beacon.finishWarmUp();
    const after = [caches.mesh.visible, caches.glintMesh.visible, trials.mesh.visible, beacon.mesh.visible];
    return { seeded, after };
}
return { mctx, frame, enterRealm, warm, getToken: () => realmToken,
    sys: { ${vars.join(", ")} } };`;

// Lane WORLD's scenery needs the GPU weather field; the story does not need it.
if (BIND.LivingWorld) BIND.LivingWorld = class { constructor() { return new Proxy({}, { get: () => () => {} }); } };
let W = null, buildErr = null;
try {
    const { bus } = await import("../src/quests/events.js");
    const args = [scene, terrain, character, rig, spells, spellHits, registry, enemies, encounters, bossEncounters, portal,
        shrine, landmarks, progression, realms, input, S, set, bus, sky, shadows, overlay, hud, minimap, motes, wake,
        pollInput, endFrame, placeCamera, null, null, ...CLASSES.map((c) => BIND[c])];
    // eslint-disable-next-line no-new-func
    W = new Function(...PARAMS, BODY)(...args);
} catch (e) {
    buildErr = String(e && e.stack || e).split("\n").slice(0, 4).join(" | ");
}
if (buildErr) {
    const fails = RESULTS.filter((r) => !r[1]);
    console.log("FAIL the world did not build: " + buildErr + fails.length);
    process.exit(1);
}
// ================================================================ the checks
const { bus } = await import("../src/quests/events.js");
const TK = await import("../src/ui/teachKeys.js");
const { xpToNext } = await import("../src/progression/progression.js");
const LOG = [];
for (const t of ["quest:step", "quest:complete", "dialogue", "reward", "deed:done", "boss:phase", "lesson:done",
    "cache:opened", "shrine:activated", "player:levelup"]) {
    bus.on(t, (p) => LOG.push({ t, p: p == null ? null : JSON.parse(JSON.stringify(p)) }));
}
const since = (i0, t) => LOG.slice(i0).filter((e) => !t || e.t === t);
const sys = W.sys, st = sys.storyStage, teach = sys.teach, cards = sys.storyCards, Q = sys.quests;
const DT = 1 / 60;
const el = (s) => document.querySelector(s);
const shown = (s) => { const e = el(s); return !!(e && e.classList.contains("show")); };
const txt = (s) => { const e = el(s); return e ? e.textContent : ""; };
/** Everything that may hold the middle of the screen. */
const PARTS = ["#dw-banner", "#dw-dialogue", "#dw-level", "#dw-lore", "#dw-lesson", "#dw-toasts", "#dw-prompt"];
let overlaps = 0, worst = "", longInFight = 0, fightNote = "";
const watch = () => {
    let n = 0;
    for (let i = 0; i < PARTS.length; i++) if (shown(PARTS[i])) n++;
    if (n > 1) { overlaps++; worst = PARTS.filter(shown).join(" + "); }
    if (st.combat) {
        const talk = shown("#dw-dialogue") && !el("#dw-dialogue").classList.contains("bark");
        if (talk || shown("#dw-banner") || shown("#dw-level") || shown("#dw-lore")) {
            longInFight++; fightNote = PARTS.filter(shown).join();
        }
    }
};
const step = () => { W.frame(S.freezeTime ? 0 : DT); watch(); };
const frames = (n) => { for (let i = 0; i < n; i++) step(); };
const secs = (s) => frames(Math.round(s / DT));
const until = (pred, maxS) => { const n = Math.ceil(maxS / DT); for (let i = 0; i < n; i++) { step(); if (pred()) return true; } return false; };
const tp = (x, z) => { character.position.set(x, terrain.heightAt(x, z), z); character.velocity.set(0, 0, 0); };
const press = (code) => dom.key(code);
const down = (code) => document.body.dispatchEvent(new dom.Event("keydown", { code, key: code, repeat: false, bubbles: true }));
const up = (code) => document.body.dispatchEvent(new dom.Event("keyup", { code, key: code, repeat: false, bubbles: true }));
const settle = (s) => until(() => st.holder === null && !Q._dirty && sys.dialogue.queue.length === 0, s || 90);
/** A boon earned on the way is on offer: Esc puts it off, as a player may. */
const pick = () => { for (let i = 0; i < 12 && until(() => sys.boonPick.isOpen, 2); i++) { press("Escape"); frames(30); } };
const blow = () => { character.health -= 0.5; };
const seed = (q, more) => {
    localStorage.setItem("driftwake_save", JSON.stringify(Object.assign({ v: 4, level: 3, xp: 0, realm: "cold",
        quest: Object.assign({ main: { cold: 4, sand: 0, ash: 0 }, killsForOnboarding: 9, hintsSeen: {}, endingSeen: false }, q) }, more || {})));
    progression.continueRun();
};

dom.lock();
until(() => sys.caches.readyRealm === "cold" && sys.trials.readyRealm === "cold" && sys.bounties.readyRealm === "cold", 90);
SHELL.phase = "playing";
S.freezeTime = false;
progression.newGame();
frames(1);
const introAlone = sys.introCard.isOpen && !PARTS.some(shown);
press("Space");
frames(2);

// ------------------------------------------------------------ lessons: moving
{
    const got = until(() => shown("#dw-lesson"), 4);
    check("T1 a fresh save: nothing over the intro card; then the first lesson is how to move, in this keyboard's keys",
        introAlone && got && teach.now.id === "move" && txt("#dw-lesson").indexOf(TK.keyName("move")) >= 0,
        { introAlone, id: teach.now.id, text: txt("#dw-lesson") });
    rig.yaw = -Math.PI * 0.5;            // away from the stone: that is the next check
    down("KeyW");
    const t0 = teach._onT, did = until(() => teach.done.move === 1, 6);
    const gone = until(() => !shown("#dw-lesson"), 2);
    check("T2 the lesson goes when it is DONE (a real W press, the rider walks), well before its time runs out",
        did && gone && since(0, "lesson:done")[0].p.id === "move", { did, gone, atS: r1(t0) });
    const run = until(() => shown("#dw-lesson") && teach.now.id === "run", 8);
    const line = txt("#dw-lesson");
    press("ShiftLeft");
    const ran = until(() => teach.done.run === 1, 4);
    up("KeyW");
    frames(30);
    check("T3 walking on brings the run lesson; a real Shift press ends it", run && ran, { run, ran, line });
}

{
    teach._near = 10;
    dom.canvas.dispatchEvent(new dom.Event("mousedown", { bubbles: true, button: 0 })); frames(2);
    dom.canvas.dispatchEvent(new dom.Event("mouseup", { bubbles: true, button: 0 }));
    press("Digit1"); frames(2);
    check("T3b a real left click and a real 1 count as the bolt and the arc learned", teach.done.bolt === 1 && teach.done.arc === 1, teach.done);
    delete teach.done.bolt; delete teach.done.arc;
}

// ------------------------------------------------------------ the first stone
{
    const i0 = LOG.length, sp = shrine.positions[0], seq = [];
    tp(sp.sx, sp.sz);
    const n0 = overlaps;
    for (let i = 0; i < 60 * 24; i++) {
        step();
        const on = PARTS.filter((s) => s !== "#dw-lesson").find(shown);
        if (on && seq[seq.length - 1] !== on) seq.push(on);
        if (seq.length > 4) break;
    }
    const d = since(i0, "dialogue").map((e) => e.p.id);
    check("P1 the first stone: the banner, then the Echo, one at a time; the Echo greets before the shrine is remarked on",
        seq[0] === "#dw-banner" && seq[1] === "#dw-dialogue" && overlaps === n0
        && d[0] === "echo.cold.1" && d[1] === "shrine.cold.cold_spawn", { seq, said: d });
}
{
    settle(60);
    bus.emit("dialogue", { speaker: "The Echo", lines: ["One line to skip.", "And a second."], id: "t.skip" });
    until(() => sys.dialogue.current && sys.dialogue.current.id === "t.skip" && shown("#dw-dialogue"), 9);
    const line0 = sys.dialogue.line, sk0 = sys.dialogue.stats.skips;
    press("KeyE"); frames(1);
    const eSkips = sys.dialogue.stats.skips - sk0;
    if (sys.shrineMenu.isOpen) { press("Escape"); frames(2); }
    until(() => shown("#dw-dialogue"), 5);
    press("KeyX"); press("KeyX"); frames(1);
    check("P2 X moves the Echo along, E does not (E is the shrine's and the cache's); the box names the X key",
        TK.skipCode() === "KeyX" && eSkips === 0 && sys.dialogue.stats.skips - sk0 === 2 && sys.dialogue.line > line0
        && /X/.test(txt("#dw-dialogue .dl-more")), { eSkips, line0, line: sys.dialogue.line, skips: sys.dialogue.stats.skips - sk0, label: txt("#dw-dialogue .dl-more"), skip: TK.skipCode() });
    settle(30);
}

// --------------------------------------------------------- a fight holds words
{
    tp(90, 90); secs(1); settle(30);
    const i0 = overlaps;
    longInFight = 0;
    blow(); frames(2);
    bus.emit("quest:complete", { realm: "cold", stepId: "t", title: "A Test of Quiet", xp: 5, rewards: [] });
    bus.emit("dialogue", { speaker: "The Echo", lines: ["This waits for the fight to end."], id: "t.hold" });
    bus.emit("reward", { kind: "lore", id: STORY.lore.cold[0].id });
    let early = 0;
    for (let i = 0; i < 60 * 5; i++) {
        if (i % 60 === 0) blow();
        step();
        if (shown("#dw-banner") || shown("#dw-dialogue") || shown("#dw-lore")) early++;
    }
    let calmAt = 0;
    const came = until(() => { calmAt += DT; return shown("#dw-banner"); }, 6);
    check("P3 in a fight nothing long is shown; it comes 3 s after the last blow",
        early === 0 && longInFight === 0 && came && calmAt > 1.8 && calmAt < 3.6, { early, longInFight, fightNote, calmAtS: r1(calmAt) });
    blow(); frames(2);
    bus.emit("dialogue", { speaker: "The Icewall", lines: ["Turn back."], id: "t.bark", bark: true });
    frames(3);
    check("P4 a bark (one short line) is allowed in a fight, alone on the stage",
        shown("#dw-dialogue") && el("#dw-dialogue").classList.contains("bark") && !shown("#dw-banner")
        && txt("#dw-dialogue .dl-who") === "The Icewall" && overlaps === i0, { who: txt("#dw-dialogue .dl-who") });
    settle(60);
    // A line that was read before the blow is not said again; newer story wins.
    secs(4);
    bus.emit("dialogue", { speaker: "The Echo", lines: ["Read this one.", "Old second line."], id: "t.old" });
    until(() => sys.dialogue.current && sys.dialogue._hold > 1, 12);
    blow(); frames(3);
    bus.emit("dialogue", { speaker: "The Echo", lines: ["The newer story."], id: "t.new" });
    const heard = [];
    for (let i = 0; i < 60 * 12; i++) {
        step();
        const c = shown("#dw-dialogue") && sys.dialogue.current ? sys.dialogue.current.lines[sys.dialogue.line] : "";
        if (c && heard[heard.length - 1] !== c) heard.push(c);
    }
    check("P6 after a fight cuts in, a line already read is not repeated and stale story gives way to the newer",
        heard.join() === "The newer story.", { heard });
    settle(30);
    bus.emit("dialogue", { speaker: "The Echo", lines: ["First."], id: "t.first" });
    bus.emit("dialogue", { speaker: "The Echo", lines: ["It sleeps."], id: "chapter.t.open" });
    bus.emit("dialogue", { speaker: "The Echo", lines: ["It wakes."], id: "chapter.t.close" });
    check("P7 a wait that ended before its opening words were said: only its last words are said",
        sys.dialogue.queue.map((d) => d.id).join() === "t.first,chapter.t.close", sys.dialogue.queue.map((d) => d.id));
    bus.emit("boss:intro", { realm: "none", kind: "none", id: "none", name: "none" });
    check("P8 face to face with a Warden, the wait's last words are old news and are not said",
        sys.dialogue.queue.map((d) => d.id).join() === "t.first", sys.dialogue.queue.map((d) => d.id));
}

// ---------------------------------------------------- levels, spells and Arts
{
    const i0 = overlaps;
    while (progression.level < 2) progression.addXP(progression.xpNeed - progression.xp, "probe");
    const got = until(() => shown("#dw-level") && cards.stats.spells > 0, 8);
    const t = [".st-kick", ".st-title", ".st-text", ".st-press"].map((s) => txt("#dw-level " + s));
    check("L1 level 2 announces its new spell: the realm's name for it, one line on what it does, and its key; time runs on",
        got && /2/.test(t[0]) && t[1].length > 2 && t[2] === STORY.spells[TK.SPELL_ACTION[
            [6, 7, 1, 3, 4, 5].find((k) => progression.unlockLevelOf(k) === 2)]].text
        && t[3].indexOf(TK.keyName(cards.stats.last === t[1] ? TK.SPELL_ACTION[[6, 7, 1, 3, 4, 5].find((k) => progression.unlockLevelOf(k) === 2)] : "")) >= 0
        && S.freezeTime === false, t);
    settle(30);
    const s0 = cards.stats.levels;
    for (const L of [21, 22, 23]) bus.emit("player:levelup", { level: L });
    until(() => shown("#dw-level"), 4);
    const kick = txt("#dw-level .st-kick");
    settle(30);
    check("L2 three levels at once are one card, for the last of them", cards.stats.levels - s0 === 1 && /23/.test(kick),
        { cards: cards.stats.levels - s0, kick });
    const all = Object.keys(STORY.spells).every((k) => STORY.spells[k].text && TK.keyName(k));
    bus.emit("art:chosen", { slot: "bolt", art: { name: "Test Art", effect: "It does a thing." }, swap: false });
    const art = until(() => shown("#dw-level") && txt("#dw-level .st-title") === "Test Art", 4);
    check("L3 every spell has a line and a key; a chosen Art gets its own card (name, effect, key), with no toast beside it",
        all && art && txt("#dw-level .st-text") === "It does a thing." && overlaps === i0,
        { all, art, press: txt("#dw-level .st-press") });
    settle(30);
}

// ----------------------------------------------------------------------- lore
{
    const bad = [], seen = {};
    let n = 0;
    for (const r of ["cold", "sand", "ash"]) for (const s of STORY.lore[r]) {
        n++;
        if (seen[s.id] || !s.title || !s.lines.length) bad.push(s.id);
        seen[s.id] = 1;
    }
    const orphans = Object.keys(STORY.loreEchoes).filter((k) => !seen[k]);
    // Every lore cache of the Cold, opened with the real E press.
    tp(200, 200); settle(60);
    const got0 = sys.caches.loreCollected("cold").length, ids = [], c0 = cards.stats.lores;
    let sites = 0;
    for (const c of sys.caches.list("cold")) {
        if (c.kind !== "lore" || c.opened) continue;
        sites++;
        const i0 = LOG.length;
        tp(sys.caches.x[c.site] + 1.2, sys.caches.z[c.site]);
        until(() => sys.caches.interactTarget === c.site, 4);
        press("KeyE"); frames(3);
        for (const e of since(i0, "reward")) if (e.p.kind === "lore") ids.push(e.p.id);
        if (sites === 1) {
            const card = until(() => shown("#dw-lore"), 12);
            const s = STORY.lore.cold.find((q) => q.id === ids[0]);
            const read = txt("#dw-lore .st-text");
            const free = S.freezeTime === false && input.panel === null;
            press("KeyX"); frames(3);
            check("R1 opening a lore cache shows the shard to read (title, every line, n of 12); play runs on; X puts it away",
                card && s && txt("#dw-lore .st-title") === s.title && s.lines.every((l) => read.indexOf(l) >= 0)
                && free && !shown("#dw-lore"), { title: txt("#dw-lore .st-title"), kick: txt("#dw-lore .st-kick"), foot: txt("#dw-lore .st-foot") });
        }
    }
    check("R2 all 36 shards exist, with unique ids; the Cold's 12 lore caches give its 12 shards, each once; each is shown",
        n === 36 && bad.length === 0 && orphans.length === 0 && got0 === 0 && sites === 12 && new Set(ids).size === 12
        && STORY.lore.cold.every((s) => ids.indexOf(s.id) >= 0), { n, bad, orphans, sites, given: new Set(ids).size });
    until(() => cards._sq.length === 0 && cards._sT === 0, 240);
    check("R3 none of the twelve cards is lost while they queue", cards.stats.lores - c0 === 12, { shown: cards.stats.lores - c0 });
    settle(120);
}
{
    const lore = {};
    for (const r of ["sand", "ash"]) {
        const op = {};
        op[r] = sys.caches.constructor ? Array.from({ length: 15 }, (_, i) => i) : [];
        await W.enterRealm(r);
        until(() => sys.caches.readyRealm === r, 90);
        const L = sys.caches.list(r).filter((c) => c.kind === "lore").length;
        lore[r] = [L, STORY.lore[r].length];
    }
    await W.enterRealm("cold");
    until(() => sys.caches.readyRealm === "cold" && sys.trials.readyRealm === "cold", 90);
    check("R4 Sand and Ash have a lore cache for every shard as well (12 and 12)",
        lore.sand[0] === 12 && lore.sand[1] === 12 && lore.ash[0] === 12 && lore.ash[1] === 12, lore);
}

// ------------------------------------------------------------------- chapters
/** Do one deed through the game's own systems (a trial and a bounty by their event). */
function doDeed(d) {
    if (d.kind === "cache") {
        tp(sys.caches.x[d.ref] + 1.2, sys.caches.z[d.ref]);
        until(() => sys.caches.interactTarget === d.ref, 4);
        press("KeyE"); frames(3);
    } else if (d.kind === "shrine") {
        const p = shrine.positions.find((q) => q.id === d.ref);
        tp(p.sx, p.sz); frames(4);
    } else if (d.kind === "trial") {
        sys.trials.records[d.ref] = { medal: 1, best: 60 };
        bus.emit("trial:finished", { id: d.ref, medal: 1, prevMedal: 0, firstMedal: true, name: d.ref });
    } else {
        sys.bounties.killed = sys.bounties.killed || {};
        bus.emit("bounty:killed", { id: d.ref, name: d.ref, realm: "cold" });
    }
    secs(0.6);
}
{
    const i0 = LOG.length;
    seed({});
    const quietLoad = !Q.chapters.cur;      // nothing opened, paid or saved mid-load
    tp(40, 40);
    until(() => Q.tracked && Q.tracked.chapter, 14);
    const ch = Q.tracked && Q.tracked.chapter, T = Q.chapters;
    const named = ch && ch.deeds.every((d) => d.text.length > 5 && !/undefined|\{/.test(d.text));
    const wp = Q.waypoint;
    const best = T.cur ? T.cur.deeds.some((d) => T._where(d.kind, d.ref) && Math.abs(T._p.x - wp.x) < 1e-3 && Math.abs(T._p.z - wp.z) < 1e-3) : false;
    frames(3);
    const drawn = document.querySelectorAll("#dw-tracker .qt-deed").length;
    check("C1 cold.5 at level 3: the wait is a chapter with a title and 3 named deeds, drawn on the tracker, the waypoint on one of them, and the Echo opens it",
        quietLoad && ch && ch.title === STORY.chapters["cold.5"].title && ch.deeds.length === 3 && named && best && drawn === 3
        && txt("#dw-tracker .qt-title") === ch.title
        && since(i0, "dialogue").some((e) => e.p.id === "chapter.cold.5.open"),
        { quietLoad, named, best, said: since(i0, "dialogue").map((e) => e.p.id), title: ch && ch.title, deeds: ch && ch.deeds.map((d) => d.text), waypoint: wp && wp.label, drawn });

    // Save half way: one deed done, reload, it is still ticked.
    doDeed(T.cur.deeds[0]);
    progression.save();
    const blob = JSON.parse(localStorage.getItem("driftwake_save"));
    progression.continueRun();
    secs(1);
    const back = Q.tracked.chapter;
    check("C2 a deed done is ticked, paid and saved; CONTINUE brings the same chapter back",
        since(i0, "deed:done").length === 1 && since(i0, "deed:done")[0].p.xp > 0 && back && back.have === 1
        && back.deeds.map((d) => d.text).join() === ch.deeds.map((d) => d.text).join() && !!blob.quest.chapter["cold.5"],
        { deed: since(i0, "deed:done").map((e) => e.p), have: back && back.have });

    let guard = 0;
    while (T.cur && T.cur.deeds.some((d) => !d.done) && guard++ < 4) doDeed(T.cur.deeds.find((d) => !d.done));
    secs(1);
    const kills = LOG.slice(i0).filter((e) => e.t === "deed:done").length;
    check("C3 three deeds and not one kill reach the Warden's level: the gate opens and the chapter closes",
        progression.level >= 6 && kills === 3 && !Q.tracked.chapter && Q.tracked.underLevel === 0
        && since(i0, "dialogue").some((e) => e.p.id === "chapter.cold.5.close"),
        { level: progression.level, deeds: kills, tracker: Q.tracked.tracker });
    settle(120);
}
{
    seed({});
    tp(40, 40);
    until(() => Q.tracked && Q.tracked.chapter, 14);
    const before = Q.chapters.cur.deeds.map((d) => d.kind + d.ref);
    const c = sys.caches.list("cold").find((q) => !q.opened && before.indexOf("cache" + q.site) < 0);
    if (c) doDeed({ kind: "cache", ref: c.site });
    const have = Q.tracked.chapter ? Q.tracked.chapter.have : -1;
    check("C4 a cache that is not on the list counts too, in place of the farthest deed", c && have === 1
        && Q.chapters.cur.deeds.some((d) => d.kind === "cache" && d.ref === c.site && d.done), { have, wasList: before });
    let threw = "";
    for (const bad of [null, 7, "x", { "cold.5": 3 }, { "cold.5": [["cache"], ["nope", 1, 1]] }, { zz: [["cache", 1, 0]] }]) {
        try { seed({ chapter: bad }); secs(0.5); } catch (e) { threw += String(e); }
    }
    check("C5 an old save (no chapter) and a damaged one both load, and still get their chapter",
        !threw && until(() => Q.tracked && !!Q.tracked.chapter, 14), { threw });
    settle(120);
}

// --------------------------------------------------------------- the Wardens
{
    const miss = [];
    for (const r of ["cold", "sand", "ash"]) for (const k of ["mini", "realm"]) {
        const w = STORY.wardens[r + "." + k];
        if (!w || !w.name || !w.before || !w.phase || !w.fall) miss.push(r + "." + k);
        else for (const s of [w.before, w.phase, w.fall]) if (s.length > 90) miss.push(r + "." + k + " long");
    }
    check("W1 six Wardens, each with a line before, at the turn and at the fall, each short enough to bark", miss.length === 0, miss);
    tp(0, 60); settle(120);
    const i0 = LOG.length, B = bossEncounters;
    B.kind = "mini"; B.state = "pending"; B.ax = 0; B.az = 0; B.phase = 1;
    character.position.z = 300; frames(30);
    const far = since(i0, "dialogue").length;
    tp(0, 90);
    until(() => since(i0, "dialogue").some((e) => e.p.id.endsWith(".before")), 8);
    frames(3);
    const hailed = shown("#dw-dialogue") && txt("#dw-dialogue .dl-who") === STORY.wardens["cold.mini"].name;
    B.state = "live"; bus.emit("boss:intro", { realm: "cold", kind: "mini", first: true });
    secs(2);
    B.phase = 2;
    until(() => since(i0, "dialogue").some((e) => e.p.id.endsWith(".phase")), 6);
    const inFight = st.combat;
    B.state = "idle"; B.phase = 1;
    bus.emit("boss:killed", { realm: "cold", kind: "mini", first: true });
    until(() => since(i0, "dialogue").some((e) => e.p.id.endsWith(".fall")), 6);
    const ids = since(i0, "dialogue").filter((e) => e.p.bark).map((e) => e.p.id.split(".").pop());
    check("W2 the Warden speaks nearing its arena (not from afar), once as its fight turns, and once as it falls",
        far === 0 && hailed && inFight && ids.join() === "before,phase,fall"
        && since(i0, "boss:phase").length === 1 && since(i0, "boss:phase")[0].p.phase === 2, { ids, hailed, inFight });
    B.kind = null;
    settle(60);
}

// -------------------------------------------------- lessons: the rest, the save
{
    progression.newGame(); frames(2);
    if (sys.introCard.isOpen) { press("Space"); frames(2); }
    check("T4 a new run keeps what the hands know: moving and running are not taught again",
        teach.done.move === 1 && teach.done.run === 1, teach.done);
    progression.save();
    const s = JSON.parse(localStorage.getItem("driftwake_save"));
    seed({}, { level: 7 });
    const vet = Object.assign({}, teach.done);
    check("T5 lessons save in their own section; a rider from before it is not taught to walk, run, surf or cast, but still meets lock and dodge",
        s.teach && s.teach.done.move === 1 && vet.move && vet.run && vet.surf && vet.bolt && vet.arc && !vet.lock && !vet.dodge, vet);
    TK.setKeyNames((a) => (a === "dodge" ? "B" : ""));
    const pad = cards.lessonText("dodge");
    TK.setKeyNames(null);
    const left = Object.keys(STORY.lessons).filter((id) => id !== "spell" && /\{/.test(cards.lessonText(id)));
    for (const k of ["wave", "bloom", "spikes", "vortex"]) if (/\{/.test(cards.lessonText(k))) left.push(k);
    check("T6 every lesson's keys come through keyName(): swap one name and the lesson says it; no token is left unfilled",
        /\[B\]/.test(pad) && left.length === 0, { pad, left });
    let seen = 0;
    teach.done = {}; for (const k of ["move", "run", "surf", "bolt", "arc"]) teach.done[k] = 1;
    seed({}); tp(40, 40);
    pick();
    settle(60);
    teach._windT = 2;
    const cut = until(() => shown("#dw-lesson") && teach.now.id === "dodge", 1);
    press("KeyQ");
    const did = until(() => teach.done.dodge === 1, 1);
    for (let i = 0; i < 60 * 6; i++) { teach._windT = 2; step(); if (teach.now.id === "dodge" && !teach.now.done) seen++; }
    check("T7 a blow being wound up brings the dodge lesson at once; Q ends it and it never comes back", cut && did && seen === 0,
        { cut, did, seen, text: cards.lessonText("dodge") });
}

{
    // The two that a stuck first rider needs: a ride stalled on a slope, and wounds.
    settle(60); tp(60, 60); secs(1);
    const c = character, upd = c.update;
    c.update = () => {};                              // hold him on the slope
    c.surfActive = true; c.speed = 0.2; down("KeyW");
    const up1 = until(() => shown("#dw-lesson") && teach.now.id === "climb", 8);
    const line = txt("#dw-lesson");
    c.surfActive = false; c.speed = 2; frames(2);
    const did = teach.done.climb === 1;
    up("KeyW"); c.update = upd; secs(3);
    c.health = c.healthMax * 0.3;
    const rest = until(() => shown("#dw-lesson") && teach.now.id === "rest", 20);
    c.health = c.healthMax; frames(2);
    // A lesson already up when a Warden steps in makes room for him.
    teach.done.lock = 0; teach.shows.lock = 0;
    teach._offer("lock");
    const B0 = teach.ctx.bosses;
    teach.ctx.bosses = { state: "live" };
    teach.update(1 / 60);
    const gone = teach.now.id === "";
    teach.ctx.bosses = B0; teach.done.lock = 1;
    check("T9 a lesson that is up when a Warden's fight begins leaves at once", gone, { gone });
    check("T8 a ride stalled on a slope says to get off and climb; bad wounds after a fight say where to heal; each ends when done",
        up1 && did && rest && teach.done.rest === 1, { up1, did, line, rest, healed: teach.done.rest });
}

// ---------------------------------------------------------- dt 0, quiet frames
{
    settle(60);
    bus.emit("dialogue", { speaker: "The Echo", lines: ["Held still."], id: "t.freeze" });
    frames(8);
    const snap = () => JSON.stringify([st.held, st.calm, sys.dialogue._shown, cards._lT, cards._sT, teach._t, teach._onT,
        sys.storyDirector._quiet, sys.storyDirector._sinceRide, Q.chapters.rev, Q.chapters._waited, el("#dw-dialogue").className]);
    const a = snap();
    for (let i = 0; i < 240; i++) W.frame(0);
    check("Z1 dt 0 (a menu holds time): 240 frames change no clock, no word, no lesson, no deed", snap() === a, { before: a });
    settle(60);
    const parts = [teach, sys.storyDirector, st, cards];
    const run = (n) => { for (let i = 0; i < n; i++) for (let k = 0; k < parts.length; k++) parts[k].update(DT); };
    run(4000);
    globalThis.gc && globalThis.gc();
    const each = parts.map((p) => { globalThis.gc(); const a = process.memoryUsage().heapUsed; for (let i = 0; i < 6000; i++) p.update(DT); return r1((process.memoryUsage().heapUsed - a) / 6000); });
    globalThis.gc(); const hs = process.memoryUsage().heapUsed;
    for (let i = 0; i < 6000; i++) document.body.classList.contains("dw-cinematic");
    const shim = r1((process.memoryUsage().heapUsed - hs) / 6000);      // the DOM shim's own cost, not the game's
    const per = each.reduce((a, b) => a + Math.max(0, b), 0) - shim;
    check("Z2 steady frames: the four story systems allocate nothing to speak of (under 64 bytes a frame)", per < 64, { bytesPerFrame: r1(per), each: { teach: each[0], director: each[1], stage: each[2], cards: each[3] }, domShim: shim });
}
check("P5 in all of the above, never two things on the stage in one frame, and never a long one in a fight",
    overlaps === 0 && longInFight === 0, { overlaps, worst, longInFight, fightNote });

{
    const bad = [];
    for (const f of ["ui/storyStage.js", "ui/storyCards.js", "ui/teachKeys.js", "quests/teachSystem.js", "quests/storyDirector.js", "quests/storyChapters.js"]) {
        const src = readFileSync(join(SRC, f), "utf8");
        if (/Math\.random/.test(src)) bad.push(f + " random");
        const cat = readFileSync(join(SRC, "quests/events.js"), "utf8").split("*/")[0];
        for (const m of src.matchAll(/\.emit\(\s*"([^"]+)"/g)) if (cat.indexOf("'" + m[1] + "'") < 0) bad.push(f + " " + m[1]);
    }
    check("S1 no Math.random in the lane's files; every event they emit is in the catalogue", bad.length === 0, bad);
}

const fails = RESULTS.filter((r) => !r[1]);
console.log("\n=== " + (RESULTS.length - fails.length) + " / " + RESULTS.length + " story checks PASS ===");
if (fails.length) console.log("FAILED: " + fails.map((f) => f[0].split(" ")[0]).join(", "));
process.exit(fails.length ? 1 : 0);
