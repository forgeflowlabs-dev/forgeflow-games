// qa_m8bugs_node.mjs -- lane REVIEW: one check for each bug found while the
// journeys, the scenes and the packs were read against each other. Each one
// was seen to fail on the code before its fix (notes/m8/REVIEW.md).
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_m8bugs_node.mjs
import * as THREE from "three";
import { build, setSeed, setLevel, step, enemyList, input, DT as SIM_DT } from "./sim_world.mjs";
const { bus } = await import("../src/quests/events.js");
const { S } = await import("../src/core/settings.js");
const { JOURNEYS } = await import("../src/quests/journeysText.js");
const { Journeys } = await import("../src/quests/journeys.js");
const { MAIN } = await import("../src/quests/questData.js");
const { Scenes } = await import("../src/cinema/scenes.js");
const { MenuNav } = await import("../src/ui/accessNav.js");
const UI = await import("../src/quests/journeysUi.js");
const DT = 1 / 60;
globalThis.KeyboardEvent = class { constructor(type, init) { this.type = type; Object.assign(this, init); this.repeat = false; } preventDefault() {} stopPropagation() { this._stop = true; } stopImmediatePropagation() { this._stop = this._stopNow = true; } };
let bad = 0;
const check = (name, ok, d) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + "  " + JSON.stringify(d === undefined ? "" : d)); };
const tried = (f) => { try { return f(); } catch (e) { return "threw: " + e.message; } };

/** The journeys in the real quest engine, as qa_campaign_node.mjs builds them. */
function world(realm, at, lit, ui) {
    const w = build(); w.addActivities();
    const j = w.j = new Journeys(w.mctx, ui);
    w.encounters.update = () => {}; w.bosses.questGate = () => false; w.bosses.spawnBoss = () => null;
    if (realm !== "cold") { w.progression.realmsUnlocked.push(realm); w.enterRealm(realm); }
    w.quests.main[realm] = at;
    for (const id of (lit || [])) w.progression.litShrines(realm).push(id);
    w.quests._dirty = true;
    w.go = (x, z, v) => { const c = w.character; c.position.x = x; c.position.y = w.terrain.heightAt(x, z); c.position.z = z; w._v = v || 0; };
    Object.defineProperty(w.character, "speed", { configurable: true, get: () => w._v || 0 });
    w.tick = (dt = DT) => {
        w.mctx.landmarks.update(dt); w.progression._touchShrines(); w.quests.update(dt);
        const E = w.enemies; for (let i = 0; i < E.alive.length; i++) if (E.alive[i]) E.despawn(E.id[i]);
    };
    for (let i = 0; i < 40; i++) w.tick();
    return w;
}

// ------------------------------------------------------------ the controller
{
    const w = world("cold", 5, ["cold_spawn"], UI), j = w.j;
    const keys = []; const hear = (e) => keys.push(e.code);
    window.addEventListener("keydown", hear, true);
    const closed = { isOpen: false };
    globalThis.SNOWFLOW = { quests: w.quests, S, rewards: { shrineMenu: closed, boonPick: closed },
        ui: { ending: { active: false }, introCard: closed, journal: { isOpen: false, tab: "main" }, worldMap: closed } };
    const nav = new MenuNav(), g = globalThis.SNOWFLOW;
    let got = "none"; j.pick.open(JOURNEYS.cold, JOURNEYS.cold.parts[5], (id) => { got = id; });
    const on = nav.surface(); nav.nav("right"); nav.nav("ok");
    check("A1 a controller can answer a journey's question", on !== null && !j.pick.isOpen && got === JOURNEYS.cold.parts[5].options[1].id, { surface: on, got });
    if (j.pick.isOpen) j.pick.take(-1);
    got = "none"; j.pick.open(JOURNEYS.cold, JOURNEYS.cold.parts[5], (id) => { got = id; }); nav.nav("back");
    check("A2 and put it off with B", got === null && !j.pick.isOpen, { got });
    if (j.pick.isOpen) j.pick.take(-1);
    g.ui.journal = { isOpen: true, tab: "journeys" }; keys.length = 0; nav.nav("ok"); const a = keys.join();
    g.ui.journal.tab = "side"; keys.length = 0; nav.nav("ok"); const b = keys.join();
    check("B1 A follows or puts aside a journey on its page, and does nothing on the others", a === "KeyF" && b === "", [a, b]);
    g.ui.journal = closed; g.ui.ending = { active: true }; keys.length = 0;
    for (const n of ["up", "down", "left", "right"]) nav.nav(n);
    const held = keys.length; nav.nav("ok"); nav.nav("start");
    check("C1 a stick still pushed forward does not skip a scene; a button does", held === 0 && keys.join() === "Space,Escape", { held, keys });
    window.removeEventListener("keydown", hear, true);
    j.dispose();
}

// ---------------------------------------------------- following, from anywhere
{
    // In the sand with a part under way, the journal's button on the cold land's card.
    const w = world("sand", 4, ["cold_spawn"]), j = w.j; w.quests.main.cold = 8; j.st.cold.part = 2; j.st.cold.met = true;
    j.st.sand.part = 1; j.st.sand.met = true; j._part = null; w.tick();
    const s = j._stops[0]; w.go(s.x, s.z, 12); for (let i = 0; i < 30; i++) { w.go(j.acts.on ? j.acts.it.x : s.x, j.acts.on ? j.acts.it.z : s.z, 12); w.tick(); }
    const live = j.acts.on && j._owner === "part", kind = j.acts.kind, phase = j.acts.phase;
    j.follow("cold", false);
    const off = j.acts.on && j._owner === "part"; j.follow("cold", true);
    const err = tried(() => { for (let i = 0; i < 600; i++) { w.go(j.acts.it.x, j.acts.it.z, 12); w.tick(); } return ""; });
    check("D1 following another land's journey leaves the one underfoot alone", live && off && err === "" && j.st.cold.off === false, { kind, phase, live, off, err });
}
{
    // The stone's light is waiting far off; the rider chooses the journey in the journal.
    const w = world("cold", 3, ["cold_spawn", "shrine_e"]), j = w.j;
    for (let i = 0; i < 60; i++) w.tick();
    j.st.cold.off = true; w.quests.main.cold = 5; w.quests._dirty = true; for (let i = 0; i < 60; i++) w.tick();
    const way = j._owner, ph = j.acts.phase;
    j.follow("cold", true); for (let i = 0; i < 60; i++) w.tick();
    check("E1 following a journey while a stone's light only waits puts the tracker and the marker on the journey", way === "way" && ph === "wait" && !!w.quests.tracked.journey && w.quests.waypoint.label === JOURNEYS.cold.name, { way, ph, tracked: w.quests.tracked.title, marker: w.quests.waypoint.label });
}
{
    // The cast is cleared under a companion who is riding (the ending does it).
    const w = world("cold", 5, ["cold_spawn"]), j = w.j, on = new Set();
    const C = w.mctx.cast = { available: true, place(id) { on.add(id); return true; }, ride(id) { on.add(id); return true; }, remove(id) { on.delete(id); }, near: (id) => on.has(id) ? 5 : Infinity };
    const part = JOURNEYS.cold.parts.findIndex((p) => p.kind === "ride"); j.st.cold.part = part; j.st.cold.met = true; j._part = null; w.tick();
    const s = j._stops[0]; w.go(s.x, s.z, 12);
    for (let i = 0; i < 90; i++) { w.go(j.acts.on ? j.acts.it.x : s.x, j.acts.on ? j.acts.it.z : s.z, 12); w.tick(); }
    const riding = j.acts.phase === "live" && on.has(JOURNEYS.cold.id); on.clear();
    for (let i = 0; i < 5; i++) { w.go(j.acts.it.x, j.acts.it.z, 12); w.tick(); }
    check("F1 a companion wiped off the field in mid ride comes back", riding && C.near(JOURNEYS.cold.id) < 10, { riding, back: on.has(JOURNEYS.cold.id) });
}
{
    // Warmth kept by a stone belongs to the run it was kept in.
    const w = world("cold", 6, ["cold_spawn"]), j = w.j, A = j.acts, a = { x: 0, z: 60 };
    A.start({ kind: "hold", realm: "cold", stops: [a], seconds: 20, foes: false }); w.go(0, 60); for (let i = 0; i < 900; i++) A.update(DT);
    const m0 = A.meter; w.progression.newGame();
    A.start({ kind: "hold", realm: "cold", stops: [{ x: 0, z: 60 }], seconds: 20, foes: false }); const m1 = A.meter; A.stop();
    check("H1 a new run finds every stone cold", m0 > 0.5 && m1 === 0, { m0: +m0.toFixed(2), m1: +m1.toFixed(2) });
}

{
    // Following a journey, a knot is cut at a stone on the way: the stone still wants its touch.
    const w = world("cold", 5, ["cold_spawn"]), j = w.j, p = w.shrine.positions.find((s) => s.id === "shrine_e");
    w.go(p.x + 20, p.z, 0); j.way = { id: p.id, kind: "cut", x: p.x, z: p.z, name: "x", said: true }; j._open = "cold"; j._openN = w.quests.ringLit("cold"); j._touch();
    for (let i = 0; i < 40; i++) w.tick();
    const follows = j.following, say = w.quests.tracked.journey ? "journey" : "stone", mark = w.quests.waypoint.kind;
    w.go(p.x - 300, p.z, 0); for (let i = 0; i < 60; i++) w.tick();
    const say2 = w.quests.tracked.journey ? "journey" : "stone", mark2 = w.quests.waypoint.kind;
    check("I1 the tracker and the marker name the same thing: the woken stone while it is near, the journey once you ride on", follows && say === "stone" && mark === "shrine" && say2 === "journey" && mark2 === "journey", { say, mark, say2, mark2, line: w.quests.tracked.tracker });
}

// --------------------------------------------------------------- the scenes
function film(o = {}) {
    const on = {}, B = { on(n, f) { (on[n] = on[n] || []).push(f); return () => {}; }, emit(n, p) { for (const f of on[n] || []) f(p); } };
    const inp = { panel: null };
    const ctx = { bus: B, input: inp, progression: { testMode: false, dead: false, save() {}, litShrines: () => [], registerSaveSection() { return () => {}; } },
        bosses: { state: "idle", fight: { i: 0 } }, enemies: { _time: 10, _pIFrameUntil: 0, alive: [1], stateT: [0.5], x: [3], z: [4] }, boonPick: { _queue: [] }, getRealm: () => "sand", registry: { count: 0 } };
    const sc = new Scenes(ctx), stage = { open() {}, close() {}, black() {}, skip() {}, hide() {}, title() {}, place() {}, dispose() {}, sub() {} };
    sc.d = { terrain: { heightAt: () => 0, edge01: () => 0 }, sky: { sunDir: new THREE.Vector3(0.5, 0.3, -0.6) }, landmarks: { instances: [], armClear: () => 1 },
        rig: { camera: new THREE.PerspectiveCamera(50, 16 / 9), yaw: 0, pitch: 0 }, character: { position: new THREE.Vector3(), velocity: new THREE.Vector3(), facing: 0, airborne: false }, shrine: { positions: [{ x: 0, z: 0 }] } };
    sc.d.landmarks.instances.push({ type: "sunderedGate", realm: "sand", x: 0, z: -260 }); sc.stage = stage; sc.available = true;
    return { sc, ctx, bus: B, inp };
}
const FALL = { realm: "cold", kind: "mini", x: 3, z: 4, first: true };
{
    const w = film(); w.inp.panel = "journal"; const a = w.sc.play("fall", FALL); if (a) w.sc._end(true, true);
    w.inp.panel = null; w.ctx.progression.dead = true; const b = w.sc.play("fall", FALL); if (b) w.sc._end(true, true);
    w.ctx.progression.dead = false; const c = w.sc.play("fall", FALL);
    check("G1 no scene starts under an open journal or map, nor on a fallen rider", a === false && b === false && c === true, { panel: a, dead: b, free: c });
}
{
    const w = film(); let under = ""; w.bus.on("scene:begin", (p) => { if (w.inp.panel) under = p.id; }); w.bus.emit("realm:entered", { realm: "sand" }); w.inp.panel = "map";
    for (let i = 0; i < 60; i++) w.sc.update(DT); w.ctx.bosses.state = "live"; w.inp.panel = null;
    for (let i = 0; i < 60; i++) w.sc.update(DT); w.ctx.bosses.state = "idle"; let n = 0; while (!w.sc.active && n++ < 120) w.sc.update(DT);
    check("G2 an arrival that had to wait for a map and a Warden is played after them, not under them", w.sc.id === "arrive.sand" && under === "", { under, id: w.sc.id, seen: w.sc.seen("arrive.sand") });
}
{
    // Skipped, and paused at once: the way up out of black runs on game time, and the pause menu lies under it.
    const w = film(); let black = 0, up = false; w.sc.stage.black = (v) => { black = v; }; w.sc.stage.open = () => { up = true; }; w.sc.stage.hide = () => { up = false; black = 0; };   // as cinema/stage.js does
    w.sc.play("fall", FALL); for (let i = 0; i < 60; i++) { w.sc.hold(); w.sc.drive(DT); w.sc.update(DT); }
    w.sc.skip(); w.sc.drive(DT); const dark = black; S.freezeTime = true; for (let i = 0; i < 5; i++) { w.sc.drive(0); w.sc.update(0); } S.freezeTime = false;
    check("K1 a menu opened right after a skipped scene is not left under the black", dark > 0.5 && black === 0 && !up, { dark: +dark.toFixed(2), black: +black.toFixed(2), up });
}
{
    // The small stones between the landmarks are solid too: a companion must not ride through one.
    const { WorldField } = await import("../src/world/wondersField.js"); const inside = [];
    for (const r of ["cold", "ash"]) {
        const w = world(r, 5, []), R = w.j.acts.route, F = new WorldField(w.mctx), A = w.shrine.positions, o = {}; w.mctx.landmarks.field = F; F.setRealm(r); for (const _ of F.build());
        let m = 0; for (let a = 0; a < A.length; a++) for (let b = 1; b < A.length; b++) {
            if (a === b || Math.hypot(A[a].x - A[b].x, A[a].z - A[b].z) > 420) continue;
            R.plan([{ x: A[a].x, z: A[a].z }, { x: A[b].x, z: A[b].z }]); while (!R.step());
            for (let d = 0; d < R.length; d++) { R.at(d, o); for (let q = 0; q < F.solidN; q++) if (Math.hypot(F.solid[q * 4] - o.x, F.solid[q * 4 + 1] - o.z) < F.solid[q * 4 + 2] + 0.4) { m++; break; } }
        }
        inside.push([r, F.solidN, m]);
    }
    check("J1 the ways between ring stones go round the small stones", inside.every((q) => q[1] > 50 && q[2] === 0), inside);
}

// ---------------------------------------------------------------- the packs
{
    // The leader is left behind and taken off the field; a body called in late gets its place in the pool.
    setSeed(3); const w = build(); w.bosses.questGate = () => false; w.enterRealm("sand"); setLevel(w, 14);
    const p = w.character.position, E = w.encounters, e = w.enemies, q = e.squads; p.set(60, w.terrain.heightAt(60, 60), 60);
    w.bot = () => { input.moveX = input.moveZ = 0; input.moving = input.surf = false; w.character.health = w.character.healthMax; };
    E._findAnchor = function () { this._ax = p.x; this._az = p.z - 32; return true; };
    E.spawnPack("Watch Post"); for (let t = 0; t < 1.6; t += SIM_DT) { for (const sl of E._slots) sl.nextAt = 1e9; step(w); }
    const lead = q.k[0].lead; e.despawn(e.id[lead]);
    e.spawn("duneImp", p.x, p.z - 30, 14); const late = enemyList(w).find((i) => i === lead); if (late !== undefined) q.join(late, 0, -1);
    w.registry.damage(e.id[lead], 1e6, { tag: "wave" }); step(w); step(w);
    check("L1 a late helper in the lost leader's place is not taken for the leader when it falls", lead >= 0 && late === lead && q.k[0].live > 0 && q.k[0].reel <= q.time && q.k[0].rage <= q.time, { lead, late, live: q.k[0].live, reel: q.k[0].reel > q.time, rage: q.k[0].rage > q.time });
}

console.log(bad ? "FAILED " + bad : "ALL PASS"); process.exit(bad ? 1 : 0);
