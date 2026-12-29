// qa_campaign_node.mjs -- lane CAMPAIGN: the three journeys and the ways the
// ring stones wake, played headless in the real modules (sim_world.mjs) with
// the DOM shim for the panel, the choice, the tracker and the journal.
//
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_campaign_node.mjs
//
// Exit 0 only if every check passes.
import { readFileSync } from "node:fs";
import { build } from "./sim_world.mjs";
const { bus } = await import("../src/quests/events.js");
const { STORY } = await import("../src/quests/storyText.js");
const { MAIN: CHAIN } = await import("../src/quests/questData.js");
const { JOURNEYS, WAY_TEXT, ACT_PANEL } = await import("../src/quests/journeysText.js");
const { Journeys, WAYS } = await import("../src/quests/journeys.js");
const { ACT } = await import("../src/quests/journeysActs.js");

const SRC = new URL("../src/", import.meta.url), DT = 1 / 60, REALMS = ["cold", "sand", "ash"];
let bad = 0;
const check = (name, ok, d) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + "  " + JSON.stringify(d === undefined ? "" : d)); };
const log = []; const evs = ["dialogue", "journey:open", "journey:part", "journey:choice", "activity:start", "activity:touch", "activity:trouble", "activity:done", "quest:complete", "shrine:activated"];
for (const e of evs) bus.on(e, (p) => log.push([e, p]));
const since = (i, e) => log.slice(i).filter((q) => q[0] === e).map((q) => q[1]);

/** A world with the journeys in it, the main chain at `at`, everything hostile kept out. */
function world(realm, at, lit) {
    const w = build(); w.addActivities();
    const j = w.j = new Journeys(w.mctx);
    w.encounters.update = () => {}; w.bosses.questGate = () => false; w.bosses.spawnBoss = () => null; w.bosses.update && (w.bosses.update = () => {});
    if (realm !== "cold") { w.progression.realmsUnlocked.push(realm); w.enterRealm(realm); }
    w.quests.main[realm] = at;
    for (const id of (lit || [])) w.progression.litShrines(realm).push(id);
    w.quests._dirty = true;
    const E = w.enemies;
    w.go = (x, z, v) => { const c = w.character; const y = w.terrain.heightAt(x, z); const dx = x - c.position.x, dz = z - c.position.z; c.position.x = x; c.position.y = y; c.position.z = z; c.velocity.x = dx / DT; c.velocity.z = dz / DT; w._v = v === undefined ? Math.hypot(dx, dz) / DT : v; };
    Object.defineProperty(w.character, "speed", { configurable: true, get: () => w._v || 0 });
    w.tick = (dt = DT) => {
        w.mctx.landmarks.update(dt); w.progression._touchShrines(); w.quests.update(dt);
        for (let i = 0; i < E.alive.length; i++) if (E.alive[i] && w.sterile !== false) E.despawn(E.id[i]);
    };
    for (let i = 0; i < 40; i++) w.tick();
    return w;
}
/** Ride toward (x, z) at v m/s for one tick. */
function toward(w, x, z, v) {
    const c = w.character.position, dx = x - c.x, dz = z - c.z, l = Math.hypot(dx, dz) || 1, s = Math.min(l, v * DT);
    w.go(c.x + dx / l * s, c.z + dz / l * s, v); w.tick();
}
/** Do what the running activity asks, as a good rider would. @returns {number} seconds, or -1 */
function play(w, max = 200, v = 15) {
    const A = w.j.acts, o = { x: 0, z: 0 };
    let t = 0;
    for (; t < max; t += DT) {
        if (!A.on) return t;
        if (A.phase !== "live") { toward(w, A.goal.x, A.goal.z, v); continue; }
        if (A.kind === "ride") toward(w, A.it.x, A.it.z, 22);
        else if (A.kind === "carry" && A.it.held) { A.route.at(A._along + 14, o); toward(w, A.route.length - A._along < 16 ? A.goal.x : o.x, A.route.length - A._along < 16 ? A.goal.z : o.z, v); }
        else if (A.kind === "chase") toward(w, A.it.x, A.it.z, 20);
        else if (A.kind === "cut") { const s = A.stops[0], c = w.character.position, a = Math.atan2(c.x - s.x, -(c.z - s.z)) + 0.35; toward(w, s.x + Math.sin(a) * 19, s.z - Math.cos(a) * 19, v); }
        else toward(w, A.goal.x, A.goal.z, 6);
    }
    return -1;
}

// ------------------------------------------------------------------ words
{
    const ids = [], long = [];
    for (const r of REALMS) for (const p of JOURNEYS[r].parts) {
        ids.push(p.id);
        for (const k of ["open", "close", "alone"]) if (p[k] && p[k].length > 3) long.push(p.id + "." + k);
        for (const k of ["during", "trouble"]) for (const l of p[k] || []) if (l.length > 105) long.push(l);
    }
    const kinds = REALMS.map((r) => new Set(JOURNEYS[r].parts.map((p) => p.kind)).size);
    check("W1 three journeys, six parts each, ids unique, five or more kinds of play in each, never more than three lines, one short line while riding",
        ids.length === 18 && new Set(ids).size === 18 && kinds.every((k) => k >= 5) && long.length === 0, { ids: ids.length, kinds, long });
    const opt = REALMS.flatMap((r) => JOURNEYS[r].parts[5].options);
    const uniq = (f) => new Set(opt.map(f)).size === 6;
    check("W2 every choice has its own gift, words, outcome and ending line; both are a gain and the pair is close in worth",
        opt.length === 6 && uniq((o) => Object.keys(o.fx)[0]) && uniq((o) => o.ending) && uniq((o) => o.outcome) && uniq((o) => o.later.warden[0]) &&
        opt.every((o) => Object.entries(o.fx).every(([k, v]) => k === "cdMult" ? v < 1 && v >= 0.9 : v > 1 && v <= 1.15)) &&
        REALMS.every((r) => { const m = JOURNEYS[r].parts[5].options.map((o) => o.moment).sort().join(); return m === "ahead,home"; }), opt.map((o) => [o.id, o.fx]));
    let all = "";
    for (const f of ["journeys", "journeysActs", "journeysFx", "journeysText", "journeysUi"]) all += readFileSync(new URL("quests/" + f + ".js", SRC), "utf8");
    check("W3 no Math.random in the journey files, every activity has a panel and a way line for each land",
        !/Math\.random/.test(all) && Object.keys(WAY_TEXT).every((k) => ACT_PANEL[k] && REALMS.every((r) => WAY_TEXT[k][r])), "");
}

// ------------------------------------------------- the published chain holds
{
    const steps = REALMS.map((r) => CHAIN[r].map((s) => s.id).join());
    check("C1 main step ids and order are as published", steps[0] === "cold.1,cold.2,cold.3,cold.4,cold.5,cold.6,cold.7,cold.8" && steps[1] === "sand.1,sand.2,sand.3,sand.4,sand.5,sand.6" && steps[2] === "ash.1,ash.2,ash.3,ash.4,ash.5,ash.6", "");
}

// ---------------------------------------------------- each way wakes a stone
for (const r of REALMS) {
    const w = world(r, r === "cold" ? 3 : 1, ["cold_spawn"]), j = w.j, times = [];
    j.st[r].off = true;                       // the ways alone
    let ok = true;
    for (let n = 0; n < 6 && ok; n++) {
        if (n === 3) { w.quests.main[r] = r === "cold" ? 5 : 3; w.quests._dirty = true; }
        const want = WAYS[r][n], i0 = log.length;
        let t = 0;
        while (w.quests.ringLit(r) === n && t < 260) {
            const A = j.acts;
            if (A.on) { const s = play(w, 200); if (s < 0) break; t += s; continue; }
            const p = w.quests.waypoint; if (!p || !Number.isFinite(p.x)) { w.tick(); t += DT; continue; }
            toward(w, p.x, p.z, 16); t += DT;
        }
        const st = since(i0, "activity:start").map((p) => p.kind), lit = w.quests.ringLit(r) === n + 1;
        times.push(want + " " + t.toFixed(0) + "s" + (st.length ? "" : " (none)"));
        ok = lit && (want === "touch" ? st.length === 0 : st[0] === want || st[0] === "hold");
    }
    check("Y1 " + r + ": all six ring stones wake, one after the other, each in its own way", ok, times);
}
{
    const w = world("cold", 3, ["cold_spawn", "shrine_e", "shrine_ne", "shrine_nw"]), j = w.j;
    j.st.cold.off = true; w.quests.main.cold = 5;
    const s = w.shrine.positions.find((p) => p.id === "shrine_w"), n = w.quests.ringLit("cold");
    const i0 = log.length;
    w.go(s.x + 1, s.z, 0); for (let i = 0; i < 90; i++) { w.go(s.x + 1, s.z, 0); w.tick(); }
    check("Y2 a save from the middle of a chain: three stones lit means the fourth asks its own thing at once, and a bare touch does not light it",
        n === 3 && w.quests.ringLit("cold") === 3 && since(i0, "activity:start").length === 1 && since(i0, "activity:start")[0].kind === WAYS.cold[3], since(i0, "activity:start"));
}

// ------------------------------------------------------ room to play in
{
    // A knot is ridden round at up to 30 m, a hold fought in at up to 20: rock there blocks the rider and buries the camera.
    const out = [];
    const shutAt = (w, x, z, room) => { let n = 0, bad = 0; for (let m = 8; m <= room; m += 4) for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12; n++; if (w.j.acts.route.solid(x + Math.sin(a) * m, z - Math.cos(a) * m, 1.5)) bad++; } return bad / n; };
    for (const r of REALMS) {
        const w = world(r, 5, []), P = w.j.places(r);
        JOURNEYS[r].parts.forEach((p, i) => { const room = { cut: 30, hold: 20, chase: 20 }[p.kind], s = P[i][P[i].length - 1]; if (room) out.push([r, p.kind, +shutAt(w, s.x, s.z, room).toFixed(2)]); });
    }
    const kinds = REALMS.reduce((n, r) => n + JOURNEYS[r].parts.filter((p) => /cut|hold|chase/.test(p.kind)).length, 0);
    // (a runaway roams a hundred metres and steers round rock, so its start may be tighter)
    check("P1 the journeys' knots and holds stand on open ground (under 8% rock), chases start on fair ground (under 15%)", out.length === kinds && out.every((q) => q[2] < (q[1] === "chase" ? 0.15 : 0.08)), out);
    const ring = [];
    for (const r of REALMS) { const w = world(r, 5, []); for (const s of w.shrine.positions) if (s.id !== "cold_spawn") ring.push([r, s.id, +shutAt(w, s.x, s.z, 30).toFixed(2)]); }
    check("P2 any ring stone may be the one with a knot or a siege: open ground at all of them", ring.length === 18 && ring.every((q) => q[2] < 0.08), ring.filter((q) => q[2] > 0.03));
}

// --------------------------------------------------------- soft failure
{
    const w = world("cold", 5, ["cold_spawn"]), j = w.j, A = j.acts, c = w.character.position;
    j.st.cold.off = true;
    const far = (x, z) => ({ x, z });
    // carry: standing still puts it out, riding back through it lights it again
    A.start({ kind: "carry", realm: "cold", stops: [far(0, 60), far(0, 260)], arrive: 6 }); j._owner = "way"; j.way = { id: "shrine_e", kind: "carry", x: 0, z: 260, name: "x", said: true };
    w.go(0, 60); for (let i = 0; i < 400 && !A.it.held; i++) w.tick();
    const held = A.it.held; let t = 0; while (A.it.held && t < 40) { w.go(c.x, c.z, 0); w.tick(); t += DT; }
    const out = !A.it.held, fails = A.fails; let back = 0;
    while (!A.it.held && back < 8) { toward(w, A.goal.x, A.goal.z, 14); back += DT; }
    check("S1 carry: the light lasts some seconds at a stand, goes out, and is picked up again within a few seconds; nothing is lost but ground",
        held && out && fails === 1 && t > 3 && t < 30 && A.it.held && back < 4 && A.on, { lasted: +t.toFixed(1), back: +back.toFixed(1), fails });
    A.stop(); j._owner = ""; j.way = null;
    // cut: doing nothing closes the knot, and it begins again by itself
    A.start({ kind: "cut", realm: "cold", stops: [far(0, 60)], cords: 3 }); j._owner = "way"; j.way = { id: "shrine_e", kind: "cut", x: 0, z: 60, name: "x", said: true };
    w.go(0, 36, 0); let q = 0; const i1 = log.length; while (A.fails === 0 && q < 90) { w.go(0, 36, 0); w.tick(); q += DT; }
    let re = 0; while (A.phase !== "live" && re < 10) { w.go(0, 36, 0); w.tick(); re += DT; }
    check("S2 cut: a missed count costs nothing and starts over within three seconds", A.fails === 1 && A.on && re < 3 && since(i1, "activity:trouble").length === 1, { closedAfter: +q.toFixed(1), again: +re.toFixed(1) });
    A.stop(); j._owner = ""; j.way = null;
    // hold: leaving drains slowly, never below nothing, coming back goes on
    A.start({ kind: "hold", realm: "cold", stops: [far(0, 60)], seconds: 20 }); j._owner = "way"; j.way = { id: "shrine_e", kind: "hold", x: 0, z: 60, name: "x", said: true };
    w.go(0, 60, 0); for (let i = 0; i < 600; i++) { w.go(0, 60, 0); w.tick(); }
    const m0 = A.meter; for (let i = 0; i < 300; i++) { w.go(0, 60 + 40, 0); w.tick(); }
    const m1 = A.meter; for (let i = 0; i < 120; i++) { w.go(0, 60, 0); w.tick(); }
    check("S3 hold: leaving the ring lets it gutter slowly, coming back carries on from there", m0 > 0.3 && m1 < m0 && m1 > 0 && A.meter > m1 && A.on, [m0, m1, A.meter].map((v) => +v.toFixed(2)));
    A.stop(); j._owner = ""; j.way = null;
    // chase: a rider who only follows at a walk still gets it in the end
    A.start({ kind: "chase", realm: "cold", stops: [far(0, 60)], from: far(0, 70), touches: 1 }); j._owner = "way"; j.way = { id: "shrine_e", kind: "chase", x: 0, z: 60, name: "x", said: true };
    let h = 0; while (A.on && h < 200) { toward(w, A.it.x, A.it.z, 7.5); h += DT; }
    check("S4 chase: it tires; even a slow rider catches it", !A.on && h < 120, { seconds: +h.toFixed(0) });
}

{
    // Falling at a hold: the rider wakes far away, the hold is dropped, and most of it is still there on the way back.
    const w = world("cold", 6, ["cold_spawn"]), j = w.j, i0 = log.length; j.st.cold.part = 4; j.st.cold.met = true; j._part = null;
    for (let i = 0; i < 40; i++) w.tick();
    const s = { x: j._stops[0].x, z: j._stops[0].z };
    w.go(s.x, s.z, 0); for (let i = 0; i < 60 * 35; i++) { w.go(s.x, s.z, 0); w.tick(); }
    const m0 = j.acts.meter; w.progression.dead = true; w.tick(); w.progression.dead = false;
    w.go(s.x + 240, s.z, 0); for (let i = 0; i < 60; i++) { w.go(s.x + 240, s.z, 0); w.tick(); }
    const gone = !j.acts.on; w.go(s.x, s.z, 0); for (let i = 0; i < 30; i++) { w.go(s.x, s.z, 0); w.tick(); }
    const m1 = j.acts.meter, during = since(i0, "dialogue").filter((p) => /\.d\d$/.test(p.id)).map((p) => p.id);
    check("S5 hold: after a fall the stone still holds over half of what had caught, and nothing is said twice", gone && m0 > 0.5 && m1 > m0 * 0.5 && m1 < m0 && new Set(during).size === during.length, { m0: +m0.toFixed(2), m1: +m1.toFixed(2), during });
}
{
    // Riding through a trial's first gate on an errand does not start the trial; free of it, it does.
    // (The world here has no trials: a stand-in with the same method, and the real file must still start them through it.)
    const w = build(), T = w.mctx.trials = { activeIdx: -1, _start(k) { this.activeIdx = k; } }, j = new Journeys(w.mctx);
    const real = readFileSync(new URL("world/trials.js", SRC), "utf8");
    j.acts.start({ kind: "carry", realm: "cold", stops: [{ x: 0, z: 60 }, { x: 0, z: 260 }], arrive: 6 }); j._owner = "way"; j.acts.phase = "live"; T._start(0, 0);
    const during = T.activeIdx; j.acts.stop(); j._owner = ""; T._start(0, 0);
    check("S6 a trial does not start under an activity, and does without one", during === -1 && T.activeIdx === 0 && /this\._start\(k,/.test(real), [during, T.activeIdx]);
}

// ------------------------------------------------------ the three journeys
for (const [k, r] of REALMS.entries()) {
    const after = CHAIN[r].findIndex((s) => s.id === JOURNEYS[r].after);
    const w = world(r, after, []), j = w.j, was = Object.assign({}, w.mctx.mods);
    const shut = !j.opened(r) && j.journal()[k].state === "locked";
    w.quests.main[r] = after + 1; w.quests._dirty = true; const i0 = log.length; w.tick();
    const opened = since(i0, "journey:open").length === 1 && j.following;
    let t = 0, guard = 0; const parts = [];
    while (j.st[r].part < 5 && guard++ < 60) {
        const p0 = j.st[r].part; let u = 0;
        while (j.st[r].part === p0 && u < 260) {
            if (j.acts.on) { const s = play(w, 220); if (s < 0) { u = 999; break; } u += s; continue; }
            const p = w.quests.waypoint; toward(w, p.x, p.z, 16); u += DT;
        }
        t += u; parts.push(JOURNEYS[r].parts[p0].kind + " " + u.toFixed(0) + "s"); if (u > 250) break;
    }
    // stop beside them and answer
    const id = JOURNEYS[r].parts[5].options[k % 2].id; j.auto = "ab"[k % 2];
    for (let u = 0; u < 60 && !j.finished(r); u += DT) { const p = j._stops ? j._stops[0] : w.quests.waypoint; const c = w.character.position; if (Math.hypot(p.x - c.x, p.z - c.z) > 6) toward(w, p.x, p.z, 14); else { w.go(c.x, c.z, 0); w.tick(); } }
    const o = j.option(r), m = w.mctx.mods, f = o ? Object.keys(o.fx)[0] : "";
    check("J1 " + r + ": opens with the first Warden down, five parts and a choice are played through, the gift is in the numbers",
        shut && opened && parts.length === 5 && o && o.id === id && Math.abs(m[f] / was[f] - o.fx[f]) < 1e-9 && since(i0, "quest:complete").some((p) => p.journey === JOURNEYS[r].id), { opened, parts, choice: o && o.id, gift: f && [was[f], m[f]] });
    // Save, load into a new world, and nothing is asked twice.
    const blob = JSON.parse(JSON.stringify(j._save()));
    const w2 = world(r, after + 1, []); w2.j._load(blob); for (let i = 0; i < 60; i++) w2.tick();
    const twice = w2.j.choose(r, JOURNEYS[r].parts[5].options[1 - k % 2].id);
    check("J2 " + r + ": the choice survives a save, gives its gift once, cannot be made again, and the tracker is back on the main quest",
        w2.j.option(r) === o && !twice && Math.abs(w2.mctx.mods[f] - m[f]) < 1e-9 && !w2.j.following && !w2.quests.tracked.journey, { saved: blob[r], tracked: w2.quests.tracked.title });
    const i2 = log.length; bus.emit("boss:killed", { realm: r, kind: "realm" });
    const fw = j.farewells();
    check("J3 " + r + ": the choice is heard of again: at that land's last Warden and in the ending",
        since(i2, "dialogue").some((p) => p.lines[0] === o.later.warden[0]) && fw.length === 1 && fw[0].line === o.ending && fw[0].ahead === (o.moment === "ahead"), fw);
}

{
    // The banner for a finished journey holds the words back: whoever says them is still standing there when they come.
    const w = world("ash", 3, []), j = w.j, D = { current: { id: "level.24" }, queue: [{ id: "journey.maren.6.after" }] };
    j.st.ash.part = 5; j.st.ash.met = true; j._part = null; w.mctx.dialogue = D; w.tick(); w.tick();
    j.choose("ash", "answer"); for (let t = 0; t < 20; t += DT) w.tick();
    const waits = j.who.on; D.current = D.queue.shift(); for (let t = 0; t < 4; t += DT) w.tick();
    const says = j.who.on; D.current = null; for (let t = 0; t < 1; t += DT) w.tick();
    check("J4 they stay until their last words are said, then go", waits && says && !j.who.on, { waits, says, after: j.who.on });
}

// ------------------------------------------- put aside, broken saves, dt 0
{
    const w = world("cold", 5, ["cold_spawn"]), j = w.j; w.tick();
    const on = !!w.quests.tracked.journey; j.follow("cold", false); for (let i = 0; i < 30; i++) w.tick();
    const off = !w.quests.tracked.journey; const main = w.quests.tracked.stepId; j.follow("cold", true); for (let i = 0; i < 30; i++) w.tick();
    check("F1 a journey can be put aside for the main quest and taken up again", on && off && main === "cold.6" && !!w.quests.tracked.journey, { main });
    const junk = [undefined, null, 7, "x", {}, { cold: 3 }, { cold: { part: 99 } }, { cold: { part: -4, choice: "nope" } }, { cold: { part: 2, choice: "keep" } }, { ash: { part: "3" } }];
    const res = junk.map((v) => { j._load(v); return [j.st.cold.part, j.st.cold.choice, j.st.ash.part]; });
    check("F2 no save, or a broken one, loads as a sane state", res.every((q) => q[0] >= 0 && q[0] <= 6 && (q[0] === 6) === (q[1] !== "") && q[2] === 0) && res[6][0] === 5 && res[8][0] === 6, res);
    j._load(undefined); for (let i = 0; i < 60; i++) w.tick();
    const snap = () => JSON.stringify([j._save(), j._t, j._ph, j._owner, j.acts.meter, j.acts.clock, j.acts.it, j.who, j.rev, w.quests.waypoint]);
    const a = snap(), i0 = log.length; for (let i = 0; i < 50; i++) w.quests.update(0);
    check("F3 dt 0 changes nothing and says nothing", snap() === a && log.length === i0, "");
}
{
    // Steady frames allocate nothing: a ride and a carry under way.
    const w = world("cold", 5, ["cold_spawn"]), j = w.j, A = j.acts; j.st.cold.off = true;
    A.start({ kind: "carry", realm: "cold", stops: [{ x: 0, z: 60 }, { x: 0, z: 300 }], arrive: 6 }); j._owner = "way"; j.way = { id: "shrine_e", kind: "carry", x: 0, z: 300, name: "x", said: true };
    w.go(0, 60); for (let i = 0; i < 600; i++) { w._v = 14; j.update(DT); }
    let b = NaN;
    if (globalThis.gc) { for (let k = 0; k < 3; k++) { gc(); const h0 = process.memoryUsage().heapUsed; for (let i = 0; i < 4000; i++) { w._v = 14; j.update(DT); } gc(); const h1 = process.memoryUsage().heapUsed; b = Math.min(Number.isNaN(b) ? 1e9 : b, (h1 - h0) / 4000); } }
    check("F4 4,000 steady frames with an activity under way keep nothing", A.on && b < 24, { bytesPerFrame: +b.toFixed(2) });
}
console.log(bad ? "FAILED " + bad : "ALL PASS"); process.exit(bad ? 1 : 0);
