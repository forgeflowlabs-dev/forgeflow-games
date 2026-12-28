// qa_scenes_node.mjs -- lane SCENES: the scene director's rules, headless.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_scenes_node.mjs
// STUBBED: the picture (stage, camera, mesh). What a scene LOOKS like is judged
// from real frames (notes/m8/SCENES.md), not here.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as THREE from "three";
import { installDom } from "./node_dom_shim.mjs";

installDom();
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const { Scenes } = await import("../src/cinema/scenes.js");
const { CAST, CAST_IDS } = await import("../src/cinema/cast.js");
const { SCENE_TEXT, SPEAKER } = await import("../src/cinema/sceneText.js");
const { HOSTS, buildScene } = await import("../src/cinema/shots.js");
const { STORY } = await import("../src/quests/storyText.js");
const { S } = await import("../src/core/settings.js");

let bad = 0;
const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d === undefined ? "" : d)); };

function world(o = {}) {
    const on = {}, log = [];
    const bus = { on(n, f) { (on[n] = on[n] || []).push(f); return () => { on[n] = on[n].filter((q) => q !== f); }; },
        emit(n, p) { log.push([n, p]); for (const f of (on[n] || []).slice()) f(p); } };
    const sections = {};
    const ctx = {
        bus, input: { moveX: 1, moveZ: 1, moving: true, surf: true, jumpPressed: true, spellPressed: 3, lookX: 5, lookY: 5, boltHeld: true },
        progression: { testMode: !!o.test, saves: 0, save() { this.saves++; }, litShrines: (r) => (o.lit || {})[r] || [],
            registerSaveSection(k, s) { sections[k] = s; return () => {}; } },
        bosses: { state: "idle", fight: { i: 0 } }, enemies: { _time: 10, _pIFrameUntil: 0, alive: [1], stateT: [0.5], x: [3], z: [4] },
        boonPick: { _queue: [{ t: 0.1 }] }, getRealm: () => "cold", registry: { count: 0 },
    };
    const sc = new Scenes(ctx);
    const cam = new THREE.PerspectiveCamera(50, 16 / 9);
    const stage = { subs: [], open() {}, close() {}, black() {}, skip() {}, hide() {}, title() {}, place() {}, dispose() {}, sub(t, w) { this.subs.push([t, w]); } };
    const up = () => {
        sc.d = { terrain: { heightAt: (x, z) => Math.sin(x * 0.1) * 4 + Math.cos(z * 0.07) * 5, edge01: () => 0 }, sky: { sunDir: new THREE.Vector3(0.5, 0.3, -0.6) },
            landmarks: { instances: [], armClear: () => 1 }, rig: { camera: cam, yaw: 0, pitch: 0 },
            character: { position: new THREE.Vector3(0, 9, 0), velocity: new THREE.Vector3(), facing: 0, airborne: false }, shrine: { positions: [{ x: 0, z: 0 }] } };
        sc.stage = stage; sc.available = true;
    };
    return { ctx, sc, bus, log, sections, stage, cam, up };
}
const run = (w, s, dt = 1 / 60) => { for (let t = 0; t < s && w.sc.active; t += dt) { w.sc.hold(); w.sc.drive(dt); w.sc.update(dt); } };

// ---- words
{
    const all = [];
    const walk = (v, p) => { if (typeof v === "string") all.push([p, v]); else for (const k in v) walk(v[k], p + "." + k); };
    walk(SCENE_TEXT, "");
    const long = all.filter(([, t]) => t.length > 96), odd = all.filter(([, t]) => /[\u2013\u2014]|\.\.\.|undefined/.test(t));
    check("T1 every line is short enough to read in one go", !long.length && !odd.length, { lines: all.length, long, odd });
    const who = Object.values(SCENE_TEXT.meet).flatMap((m) => m.lines.map((l) => l[0]));
    check("T2 every speaker has a name and a body", who.every((id) => SPEAKER[id] && CAST[id]), [...new Set(who)]);
    check("T3 one of the fallen in each land, and each has a meeting", ["cold", "sand", "ash"].every((r) => HOSTS[r] && CAST[HOSTS[r].id].realm === r && SCENE_TEXT.meet[HOSTS[r].id].lines.length >= 6), CAST_IDS);
}
// ---- saves
{
    const w = world();
    const L = (v, i) => { w.sections.scenes.deserialize(v, i); return Object.keys(w.sc._seen).sort().join(); };
    check("S1 a new run has seen nothing", L(null, { reason: "new", schemaVer: 0 }) === "", w.sc._seen);
    check("S2 no stored run: nothing seen", L(null, { reason: "register", schemaVer: 0 }) === "", w.sc._seen);
    check("S3 a save from before scenes never gets the opening", L(undefined, { reason: "load", schemaVer: 3 }) === "opening", w.sc._seen);
    const o = world({ lit: { sand: [1], ash: [1] } });
    o.sections.scenes.deserialize(undefined, { reason: "load", schemaVer: 3 });
    check("S4 nor the arrival in a land it has already walked", o.sc.seen("arrive.sand") && o.sc.seen("arrive.ash"), o.sc._seen);
    check("S5 a run closed during the opening does not wait for it", L({ v: 1, seen: {} }, { reason: "load", schemaVer: 3 }) === "opening", w.sc._seen);
    w.sc._seen = { opening: 1, "meet.sera": 1 };
    const back = JSON.parse(JSON.stringify(w.sections.scenes.serialize()));
    w.sc._seen = {};
    check("S6 what was seen survives a save", L(back, { reason: "load", schemaVer: 3 }) === "meet.sera,opening", back);
    let threw = 0;
    for (const v of [5, "x", [], { seen: 7 }, { seen: null }]) try { L(v, { reason: "load", schemaVer: 3 }); } catch { threw++; }
    check("S7 a damaged section never throws", threw === 0, threw);
}
// ---- when a scene may play
{
    const w = world();
    check("P1 no rider mesh: play is a quiet no", w.sc.play("arrive.sand") === false && w.sc.cast.available === false && w.sc.cast.place("sera", 0, 0) === false && w.sc.cast.near("sera") === Infinity, "");
    w.up();
    check("P2 an unknown scene is a quiet no", w.sc.play("nope") === false && !w.sc.active, "");
    const F = { realm: "cold", kind: "mini", x: 3, z: 4, first: true };
    w.ctx.bosses.state = "live";
    check("P3 never during a Warden", w.sc.play("fall", F) === false, "");
    w.ctx.bosses.state = "idle"; S.freezeTime = true;
    check("P4 never while time is held", w.sc.play("fall", F) === false, "");
    S.freezeTime = false;
    check("P5 a recalled Warden gets no scene", w.sc.warden({ ...F, recall: true }) === false && w.sc.warden({ ...F, first: false }) === false, "");
    const t = world({ test: true }); t.up();
    check("P6 ?test boots start nothing by themselves", t.sc.auto === false && t.sc.warden(F) === false, "");
}
// ---- one scene, start to end, on hills
{
    const w = world(); w.up();
    const F = { realm: "cold", kind: "mini", x: 3, z: 4, first: true };
    const ok = w.sc.warden(F), i = w.ctx.input;
    w.sc.hold();
    check("H1 the player is held", ok && !i.moving && !i.surf && !i.jumpPressed && i.spellPressed === 0 && !i.boltHeld && i.lookX === 0, i);
    check("H2 and cannot be hurt, and no boon opens over it", w.ctx.enemies._pIFrameUntil > w.ctx.enemies._time && w.ctx.boonPick._queue[0].t >= 0.8, "");
    let low = 1e9, t = 0;
    while (w.sc.active && t < 30) {
        w.sc.hold(); w.sc.drive(1 / 60); w.sc.update(1 / 60); t += 1 / 60;
        const p = w.cam.position; low = Math.min(low, p.y - w.sc.d.terrain.heightAt(p.x, p.z));
    }
    check("C1 the eye never goes under the ground", low >= 0.319, low);
    check("C2 it ends by itself and says so once", t > 4 && t < 6 && w.log.filter((l) => l[0] === "scene:end").length === 1 && w.log.at(-1)[1].skipped === false, t);
    check("C3 his last words were on screen", w.stage.subs.some((s) => s[0] === STORY.wardens["cold.mini"].fall), w.stage.subs);
    const q = w.cam.position.clone(); w.sc.drive(0);
    check("C4 held time moves nothing", q.equals(w.cam.position), "");
}
// ---- skipping
{
    const w = world(); w.up();
    w.sc.warden({ realm: "ash", kind: "realm", x: 0, z: 0, first: true });
    const early = w.sc.skip(); run(w, 0.8);
    const late = w.sc.skip();
    check("K1 a key held from the fight does not throw it away; a real press does", !early && late && !w.sc.active && w.log.at(-1)[1].skipped === true, { early, late });
}
// ---- the six Wardens
{
    const miss = [];
    for (const r of ["cold", "sand", "ash"]) for (const k of ["mini", "realm"]) {
        const w = world(); w.up();
        if (!buildScene("fall", w.sc, { realm: r, kind: k, x: 0, z: 0 })) miss.push(r + k);
    }
    check("W1 every Warden has a fall", !miss.length, miss);
}
// ---- the scene files hold the house rules
{
    const src = ["cast", "scenes", "shots", "stage", "breaking", "spirit.glsl", "sceneText"].map((f) => readFileSync(join(SRC, "cinema", f + ".js"), "utf8")).join("\n");
    check("R1 no Math.random", !/Math\.random/.test(src), "");
    check("R2 main.js wires it once", (readFileSync(join(SRC, "main.js"), "utf8").match(/mctx\.scenes\.attach\(/g) || []).length === 1, "");
}
console.log(bad ? "FAILED " + bad : "ALL PASS");
process.exit(bad ? 1 : 0);
