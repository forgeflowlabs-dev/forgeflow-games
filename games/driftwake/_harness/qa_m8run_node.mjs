// qa_m8run_node.mjs -- lane RUN: one check for each fault a whole played run showed.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_m8run_node.mjs [src folder, default ../src]
// Each was seen to fail on the code before its fix (notes/m8/RUN.md).
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { installDom } from "./node_dom_shim.mjs";
installDom();
const SRC = process.argv[2] ? "file:///" + process.argv[2] + "/" : new URL("../src/", import.meta.url).href;
const get = (p) => import(SRC + p);
const { TeachSystem } = await get("quests/teachSystem.js");
const { Scenes } = await get("cinema/scenes.js");
const { Ending } = await get("ui/ending.js");
let bad = 0;
const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d === undefined ? "" : d)); };
const tried = (f) => { try { return f(); } catch (e) { return "threw: " + e.message; } };

// ---- a lesson whose moment keeps passing does not come back for the whole game
{
    const P = { level: 5, unlocked: new Set([6, 7, 1]), unlockLevelOf: () => 1 };
    const mk = () => { const t = new TeachSystem({ progression: P, quests: { main: { cold: 5 } }, character: { health: 9, healthMax: 10, speed: 0, position: { x: 0, y: 0, z: 0 } }, bosses: { state: "idle" } }); t.done.move = t.done.run = t.done.surf = t.done.bolt = t.done.map = t.done.journal = 1; t._watch = () => {}; t._can = (k) => k === 7; return t; };
    const t = mk(); let shows = 0, was = "", lock = false;
    // a pack every 20 s, near for 4 s: too short for a whole showing
    for (let s = 0; s < 1500; s += 0.1) { t._near = s % 20 < 4 ? 10 : 99; t.update(0.1); if (t.now.id === "arc" && was !== "arc") shows++; was = t.now.id; if (was === "lock") lock = true; }
    check("L1 a lesson cut short again and again is given up in the end", shows > 2 && shows <= 15, { shows });
    check("L2 and the lessons after it do not wait for it for ever", lock, { lock });
}

{
    const { Journeys } = await get("quests/journeys.js"), at = (held, owner) => { const w = {}; Journeys.prototype.point.call({ _held: false, quests: { realm: "cold" }, _owner: owner, _part: { id: "sera.4" }, way: { name: "Hoarlight Anchor" }, acts: { on: true, kind: "carry", phase: "live", it: { held }, goal: { x: 1, z: 2 } } }, w); return w.label; };
    const r = [at(true, "way"), at(false, "way"), at(true, "part"), at(false, "part")];
    check("L3 a light that was dropped is named as what to ride to", r[0] === "Hoarlight Anchor" && r[1] === "The light" && r[2] !== "The light" && r[3] === "The light", r);
}

// ---- the eye sees over the ground
const world = (heightAt, body) => {
    const bus = { on: () => () => {}, emit() {} };
    const ctx = { bus, input: {}, progression: { registerSaveSection: () => () => {}, save() {} }, bosses: { state: "idle", fight: { i: 0 } }, getRealm: () => "cold", registry: { count: 0 },
        enemies: { _time: 1, _pIFrameUntil: 0, alive: [1], stateT: [0.5], x: [body.x], z: [body.z] } };
    const sc = new Scenes(ctx), cam = new THREE.PerspectiveCamera(50, 16 / 9);
    sc.d = { terrain: { heightAt, edge01: () => 0 }, sky: { sunDir: new THREE.Vector3(0.5, 0.3, -0.6) }, landmarks: { instances: [], armClear: () => 1 }, rig: { camera: cam, yaw: 0, pitch: 0 },
        character: { position: new THREE.Vector3(body.x + 6, heightAt(body.x + 6, body.z), body.z), velocity: new THREE.Vector3(), facing: 0 }, shrine: { positions: [{ x: 0, z: 0 }] } };
    sc.stage = new Proxy({}, { get: () => () => {} }); sc.available = true;
    return { sc, cam, ctx };
};
const blocked = (T, cam, x, y, z) => { let m = 0; for (let k = 1; k < 40; k++) { const f = k / 40; m = Math.max(m, T(cam.position.x + (x - cam.position.x) * f, cam.position.z + (z - cam.position.z) * f) - (cam.position.y + (y - cam.position.y) * f)); } return m; };
{
    const rows = [];
    for (let n = 0; n < 40; n++) {
        const T = (x, z) => Math.sin(x * 0.31 + n) * 1.5 + Math.cos(z * 0.27 + n * 2) * 1.4 + Math.sin((x + z) * 0.09 + n) * 4, x = n * 7.3, z = -n * 4.1;
        const w = world(T, { x, z }); w.sc.warden({ realm: "cold", kind: "mini", x: 0, z: 0, first: true });
        let m = 0; for (let t = 0; t < 4.9; t += 1 / 30) { w.sc.drive(1 / 30); if (w.sc.active) m = Math.max(m, blocked(T, w.cam, x, T(x, z) + 1.2, z)); }
        if (m > 0) rows.push([n, +m.toFixed(2)]);
    }
    check("E1 a fallen Warden is never behind a rise, whatever the ground", !rows.length, rows);
    let near = 1e9;
    for (let n = 0; n < 24; n++) { const a = n / 24 * 6.283, T = () => 0, x = Math.sin(a) * 9, z = Math.cos(a) * 9, w = world(T, { x, z }); w.sc.warden({ realm: "sand", kind: "realm", x: 0, z: 0, first: true }); for (let t = 0; t < 4.9; t += 0.1) { w.sc.drive(0.1); if (w.sc.active) near = Math.min(near, Math.hypot(w.cam.position.x, w.cam.position.z)); } }
    check("E2 the eye does not stand in the gate that opens where he fought", near > 3, { nearest: +near.toFixed(1) });
}

// ---- nobody walks into the picture
if (!process.argv[2]) {
    const { build, setSeed, setLevel, step, input } = await import("./sim_world.mjs");
    setSeed(5); const w = build(); w.bosses.questGate = () => false; w.encounters.update = () => {}; setLevel(w, 10);
    const e = w.enemies, p = w.character.position; w.bot = () => { input.moveX = input.moveZ = 0; input.moving = input.surf = false; w.character.health = w.character.healthMax; };
    const run = (truce) => { e.clear(); for (let k = 0; k < 4; k++) e.spawn("duneImp", p.x + 24 + k, p.z + k, 10); for (let i = 0; i < e.alive.length; i++) if (e.alive[i]) e.state[i] = 2; let m = 1e9; for (let s = 0; s < 12; s += 1 / 60) { e.truce = truce; step(w); for (let i = 0; i < e.alive.length; i++) if (e.alive[i]) m = Math.min(m, Math.hypot(e.x[i] - p.x, e.z[i] - p.z)); } return +m.toFixed(1); };
    const free = run(false), scene = run(true); e.truce = false;
    check("N1 a pack that would come for the rider stays away during a scene", free < 6 && scene > 15, { free, scene });
    const s = world(() => 0, { x: 3, z: 3 }); s.sc.warden({ realm: "cold", kind: "mini", x: 0, z: 0, first: true }); s.sc.hold(); const on = s.ctx.enemies.truce; s.sc._end(true, true);
    check("N2 the truce begins and ends with the scene", on === true && s.ctx.enemies.truce === false, { on, after: s.ctx.enemies.truce });
}

// ---- a toast that comes while another is shown never holds the stage unseen
{
    const { StoryStage } = await get("ui/storyStage.js"), { Toasts } = await get("ui/toasts.js");
    const play = (late) => {
        const H = {}, bus = { on: (n, f) => { (H[n] = H[n] || []).push(f); return () => {}; }, emit: (n, p) => { for (const f of H[n] || []) f(p); } };
        const ctx = { bus, input: { locked: true, panel: null }, getRealm: () => "cold", character: { health: 10, speed: 0 }, registry: { eventCount: 0 }, bosses: { state: "idle" } };
        const st = new StoryStage(ctx), to = new Toasts(ctx);
        let stuck = 0, said = -1, deed = false, line = 0;
        st.add({ name: "dialogue", rank: 50, long: true, wants: () => line > 0 });
        for (let t = 0; t < 30; t += 1 / 60) {
            if (Math.abs(t - 1) < 1 / 120) bus.emit("glass:changed", { delta: 10 });
            if (Math.abs(t - 1 - late) < 1 / 120) { bus.emit("deed:done", { have: 1, need: 6, name: "x", xp: 5 }); line = 3; }
            st.update(1 / 60); to.update(1 / 60);
            if (to.live.some((q) => q.kind === "deed")) deed = true;
            if (st.on("toasts") && !to.live.length) stuck += 1 / 60;
            if (st.on("dialogue")) { line -= 1 / 60; if (said < 0) said = +t.toFixed(1); }
        }
        return { late, deed, said, stuck: +stuck.toFixed(1) };
    };
    const r = [];
    for (const late of [0, 0.5, 1.5, 2.5, 3.1, 5]) { const q = tried(() => play(late)); if (!(q.deed && q.said > 0 && q.said < 12 && q.stuck < 0.2)) r.push(q); }
    check("S1 a toast that came too late to join is shown next, and the story after it", !r.length, r);
}
// ---- a run that loads inside a gate can still take it
{
    const { RealmPortal: A, Portal: B } = await get("world/portal.js"), P = (A || B).prototype;
    const go = (path) => { let to = ""; const g = { _open: true, _entered: false, _armed: false, _walked: 0, _lx: NaN, _lz: NaN, _g: 1, _pulseT: 0, x: 0, z: 0, token: "sand", _shading: { sss: {}, sssRadius: {}, glint: {}, grazing: {} }, _tintAmt: {}, onEnter: (t) => { to = t; } }; let n = 0; for (; n < 600 && !to; n++) { const q = path(n / 60); P.update.call(g, 1 / 60, q[0], q[1]); } return to ? +(n / 60).toFixed(1) : -1; };
    const r = { still: go(() => [1, 1]), about: go((t) => [Math.sin(t * 2) * 1.5, 0]), out: go((t) => [t < 1 ? 1 : t < 2 ? 5 : 1, 0]) };
    check("P1 walking about inside a gate that was not walked into takes it, standing does not", r.still === -1 && r.about > 1 && r.out > 1.9, r);
}
// ---- the ending waits for the crossing's veil
{
    const real = document.getElementById; let up = true; document.getElementById = (id) => id === "dw-veil" ? { classList: { contains: () => up } } : real ? real.call(document, id) : null;
    let t = 1000; const E = tried(() => { const e = new Ending({ bus: { on: () => () => {}, emit() {} }, character: { position: { x: 0, y: 0, z: 0 } } }); e.now = () => t; e._loop = () => {}; return e; });
    const r = tried(() => { E.start(["one", "two", "three"]); for (let k = 0; k < 60; k++) { t += 100; E.tick(); } const under = [E.phase, E.lineIx, E._line.textContent]; up = false; E.tick(); const first = E._line.textContent; t += 4000; E.tick(); const still = E.lineIx; t += 1000; E.tick(); return { under, first, still, then: E.lineIx }; });
    check("F1 her first words are said to the picture, not under the title card", r.under && r.under[1] === 0 && r.under[2] === "" && r.first === "one" && r.still === 0 && r.then === 1, r);
    document.getElementById = real;
}
// ---- the marks of the lock are not in a film
check("M1 the lock's marks go when a scene or a card has the screen", /input\.panel/.test(readFileSync(new URL(SRC + "ui/lockReticle.js"), "utf8")), "");
// ---- the browser refused the mouse after PLAY (a stall outlives the click): say so, but never hold a page where it is forbidden
{
    const { Relock } = await get("ui/relock.js"), add = document.addEventListener, on = {}, was = document.pointerLockElement;
    const mk = () => { for (const k in on) delete on[k]; document.addEventListener = (n, f) => { on[n] = f; }; const S = { freezeTime: false }, r = new Relock({ S, input: { panel: "" }, playing: () => true, busy: () => false, open() {} }); document.addEventListener = add;
        const run = () => { for (let k = 0; k < 40; k++) r.update(1 / 60); return S.freezeTime; }, no = () => on.pointerlockerror && on.pointerlockerror(); return { run, no, r }; };
    document.pointerLockElement = null;
    const a = mk(), never = a.run(); a.no(); const told = a.run();
    document.pointerLockElement = {}; on.pointerlockchange(); const free = a.run();
    document.pointerLockElement = null; for (let k = 0; k < 9; k++) a.no(); const esc = a.run();
    const b = mk(); let last = true; for (let k = 0; k < 4; k++) { b.no(); last = b.run(); }
    document.pointerLockElement = was;
    check("R1 a refused mouse is asked for with a click, and a page that forbids it still plays", !never && told && !free && esc && !last, { never, told, free, esc, forbidden: last });
}
console.log(bad ? "FAILED " + bad : "ALL PASS"); process.exit(bad ? 1 : 0);
