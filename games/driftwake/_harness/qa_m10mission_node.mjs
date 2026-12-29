/**
 * M10 LANE MISSION: one mission at every moment, eighteen strongholds that can all
 * be taken, nothing that starts by accident, old saves. The rider here is scripted
 * (it rides and shoots, foes stand still); that the sieges are a good fight is
 * judged by playing, not here. OLD=1 with OLDSRC=<src of the build before> runs
 * the claims that existed as defects there, to see them fail.
 */
import { existsSync, readFileSync } from "node:fs";
import { build } from "./sim_world.mjs";
const DT = 1 / 30, REALMS = ["cold", "sand", "ash"];
let fails = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const check = (n, ok, i) => { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(i === undefined ? "" : i)); };
const want = (s) => !only || only.test(s);
const src = (f) => { const base = process.env.OLDSRC ? "file:///" + process.env.OLDSRC.replace(/\\/g, "/") + "/" : new URL("../src/", import.meta.url).href; const u = new URL(f, base); return existsSync(u) ? readFileSync(u, "utf8") : ""; };

/* ---- the owner's complaints, on the source: these fail on the build before */
check("a course needs choosing before a crossing starts it", /if \(k !== this\.picked\)/.test(src("world/trials.js")));
for (const [f, k] of [["world/wondersRide.js", "lines"], ["world/caches.js", "caches"], ["world/bounties.js", "bounties"], ["world/trials.js", "trials"]])
    check(k + " wait until the mission has spoken of them", new RegExp('known\\("' + k + '"\\)').test(src(f)));
check("the quest engine points where the mission says", /this\.mission\.point\(w\)/.test(src("quests/questSystem.js")));
if (process.env.OLDSRC) { console.log(fails + " failed on " + process.env.OLDSRC); process.exit(fails ? 1 : 0); }

const { bus } = await import("../src/quests/events.js");
const { Journeys } = await import("../src/quests/journeys.js");
const { Strongholds, OPS, SIEGE } = await import("../src/world/strongholds.js");
const { Garrisons } = await import("../src/combat/garrisons.js");
const { Captains } = await import("../src/combat/captains.js");
const { Mission } = await import("../src/quests/mission.js");
const { StrongholdsFx } = await import("../src/world/strongholdsFx.js");
const { HOLDS, sizeOf } = await import("../src/quests/strongholdData.js");
const { OFFERS } = await import("../src/quests/missionText.js");
const { MAIN } = await import("../src/quests/questData.js");

const log = [];
for (const e of ["mission:chapter", "mission:start", "mission:step", "mission:done", "mission:offer", "stronghold:near", "stronghold:start", "stronghold:object", "stronghold:freed", "stronghold:lost", "dialogue", "shrine:activated"]) bus.on(e, (p) => log.push([e, p]));
const since = (i, e) => log.slice(i).filter((q) => q[0] === e).map((q) => q[1]);

function world(realm, at, opt = {}) {
    const w = build(); w.addActivities(); w.mctx.hazards = w.hazards;
    // the real garrisons and captains (lane WAR), as main.js builds them
    w.mctx.captains = new Captains(w.enemies, { solids: () => null, hooks: w.bosses.fight.hooks });
    w.mctx.garrisons = new Garrisons({ enemies: w.enemies, registry: w.registry, controller: w.character, bus, captains: w.mctx.captains, solids: () => null, view: () => w.rig.forward });
    w.j = new Journeys(w.mctx); w.S = new Strongholds(w.mctx); w.M = new Mission(w.mctx);
    w.encounters.update = () => {}; w.bosses.update = () => {};
    if (realm !== "cold") { w.progression.realmsUnlocked.push(realm); w.enterRealm(realm); }
    const c = w.character;
    c.healthMax = 1e6; c.health = 1e6;
    Object.defineProperty(c, "speed", { configurable: true, get: () => w._v || 0 });
    w.go = (x, z, v) => { const p = c.position; c.velocity.x = (x - p.x) / DT; c.velocity.z = (z - p.z) / DT; p.x = x; p.z = z; p.y = w.terrain.heightAt(x, z); w._v = v; };
    w.tick = () => {
        w.registry.update(DT); w.mctx.landmarks.update(DT); w.enemies.update(DT); w.mctx.captains.update && w.mctx.captains.update(DT); w.mctx.garrisons.update(DT); w.S.update(DT); w.M.update(DT); w.fx.update(DT); w.most = Math.max(w.most || 0, w.fx.yard.nv, w.fx.about.nv);
        w.progression.update(DT); w.quests.update(DT); w.registry.endFrame(); w.t += DT;
    };
    w.fx = new StrongholdsFx(w.mctx);
    w.end = () => { w.S.dispose(); w.M.dispose(); w.j.dispose(); };
    for (let i = 0; i < 30; i++) w.tick();
    if (at !== undefined) { w.quests.main[realm] = at; w.quests._dirty = true; for (let i = 0; i < 3; i++) w.tick(); }
    return w;
}
function ride(w, x, z, v) {
    const c = w.character.position, dx = x - c.x, dz = z - c.z, l = Math.hypot(dx, dz) || 1, m = Math.min(l, v * DT);
    w.go(c.x + dx / l * m, c.z + dz / l * m, v); w.tick();
}
const hurt = (w, id, dmg) => { const s = w.registry.slot(id); if (s >= 0 && w.registry.hp[s] > 0) w.registry.damage(id, dmg, null); };
/** Play the siege: ride to what the goal says, shoot what stands. @returns seconds, or -1 */
function siege(w, max = 420) {
    const S = w.S, R = w.registry, E = w.enemies;
    let t = 0, k = 0, spin = 0;
    const seen = {};
    for (; t < max; t += DT) {
        w.character.healthMax = 1e6; w.character.health = 1e6;      // (a new level sets both: this rider does not fall, the jobs are what is asked)
        const L = S.live;
        if (!L) return { t, seen };
        if (process.env.DBG && Math.round(t / DT) % 300 === 0) console.log(S.live.id, S.live.n, S.ph, S.what, 'goal', S.goal, 'at', w.character.position.x.toFixed(1), w.character.position.z.toFixed(1), S._a, S._in, S.handle && [S.handle.alive, S.handle.killed, S.handle.state]);
        const p = S.phase, op = p && !S._opDone ? p.op : "", g = S.goal, c = w.character.position, d = Math.hypot(g.x - c.x, g.z - c.z);
        seen[S.what] = (seen[S.what] || 0) + DT;
        // foes fall one every 0.7 s, once the job in hand allows
        if ((k -= DT) <= 0) {
            k = 0.7;
            for (let i = 0; i < E.alive.length; i++) if (E.alive[i] && !(R.hp[R.slot(E.id[i])] > 0)) E.despawn(E.id[i]);
            const rite = op === "rite", tw = op === "twins";
            for (let i = 0; i < E.alive.length; i++) if (E.alive[i] && R.hp[R.slot(E.id[i])] > 0) {
                if (tw && S.things.some((o) => o.on && o.st !== 2 && o.v === E.id[i])) continue;
                hurt(w, E.id[i], 1e9); break;
            }
            if (tw) for (const o of S.things) if (o.on && o.st !== 2) { hurt(w, o.v, 1e9); break; }
            if (rite) for (const o of S.things) if (o.on && o.st !== 2) { hurt(w, o.v, 1e9); break; }
            for (const o of S.things) if (o.on && o.id >= 0) { hurt(w, o.id, R.hpMax[R.slot(o.id)] * 0.3); break; }
        }
        if (op === "loop") { const a = Math.atan2(c.x - g.x, c.z - g.z) + 0.7; if (d > 13) ride(w, g.x, g.z, 12); else ride(w, g.x + Math.sin(a) * 7, g.z + Math.cos(a) * 7, 9.5); continue; }
        if (op === "chains" || op === "bell" || op === "ledges" || op === "rite" || op === "twins" || (S.ph === "fight") || (S.ph === "captain")) { spin += DT * 0.6; ride(w, L.x + Math.sin(spin) * 15, L.z + Math.cos(spin) * 15, 11); continue; }
        ride(w, g.x, g.z, op === "hold" && d < 3 ? 1 : 12.4);
    }
    return { t: -1, seen, phase: S.live && S.live.n, what: S.what, have: S.have, need: S.need };
}

/* ------------------------------------------------------------- the list */
if (want("list")) {
    const tw = [], gifts = [];
    for (const r of REALMS) for (const id of HOLDS[r].order) { const h = HOLDS[r][id]; tw.push(h.twist); gifts.push(h.gift.name); for (const p of h.phases) if (p.op && !OPS[p.op]) check("op " + p.op, false); }
    check("eighteen strongholds, eighteen different twists, eighteen gifts", new Set(tw).size === 18 && new Set(gifts).size === 18, tw);
    const first = sizeOf("cold", "shrine_e");
    check("the first is the smallest of its land", HOLDS.cold.order[0] === "shrine_e" && HOLDS.cold.order.every((id) => sizeOf("cold", id) >= first), first);
}

{
    const { QuestSystem } = await import("../src/quests/questSystem.js"), tick = QuestSystem.prototype._tickEnding;
    const c = { position: { x: 0, y: 6, z: 0 }, airborne: true };
    const q = { _endingTouched: false, _endingNear: false, realm: "cold", main: { ash: MAIN.ash.length - 1 }, _chainOpen: () => true, shrine: { positions: [{ x: 0, z: 0 }] }, character: c, endingEligible: () => true, journeys: null };
    tick.call(q); const air = q._endingTouched; c.position.x = 30; tick.call(q); const past = q._endingTouched; c.airborne = false; tick.call(q);
    check("the ending waits for a rider in the air to land, and his touch is not lost", !air && !past && q._endingTouched === true, { air, past, landed: q._endingTouched });
}

/* ---------------------------------------------- every one of them is played */
if (want("siege")) for (const r of REALMS) {
    const ring = MAIN[r].findIndex((s) => s.rule.type === "ring"), w = world(r, ring);
    if (!w.progression.isShrineLit(r, "cold_spawn")) { const a = w.shrine.positions[0]; w.go(a.x, a.z, 5); w.tick(); w.quests.main[r] = Math.max(w.quests.main[r], ring); }
    for (const id of HOLDS[r].order) {
        const p = w.S.pos(id), i0 = log.length, lv = w.progression.level;
        // the journeys and Wardens in between are not played here
        for (const b of Object.values(w.j.st)) { b.off = true; b.late = true; }
        // straight at the stone at first: it must not light
        w.go(p.x + 100, p.z, 12); for (let q = 0; q < 6; q++) w.tick();      // some way still to ride
        const from = w.S.live && w.S.live.id === id;
        const fetch = HOLDS[r][id].phases[0].op === "carry";
        if (!fetch) { w.go(p.x, p.z, 12); w.tick(); w.tick(); }
        const held = !w.progression.isShrineLit(r, id);
        w.go(p.x + 60, p.z, 12); w.tick();
        const op = HOLDS[r][id].phases[0].op, skipped = !!op && !fetch && w.S._opDone;
        const got = siege(w);
        const freed = since(i0, "stronghold:freed");
        check(r + " " + HOLDS[r][id].name + " (" + HOLDS[r][id].twist + "): held against a touch, then taken",
            from && held && !skipped && got.t > 0 && freed.length === 1 && freed[0].id === id && w.progression.isShrineLit(r, id),
            { from, held, skipped, freed: freed.map((f) => f.id), seconds: Math.round(got.t), level: [lv, w.progression.level], told: Object.keys(got.seen).length, phase: got.phase, what: got.what, have: got.have, need: got.need });
        let twice = false; w.S.wanted = id;                                   // the mission still names it in that frame
        for (let q = 0; q < 230; q++) { w.tick(); if (w.S.live && w.S.live.id === id) twice = true; }
        if (twice || fetch) check(r + " " + HOLDS[r][id].name + ": once freed, its siege never begins again", !twice, { fetch });
    }
    const B = w.bosses;
    check(r + ": six freed anchors leave no level to wait for before the last Warden", w.progression.level >= B.levelFloor("realm"), { level: w.progression.level, floor: B.levelFloor("realm") });
    check(r + ": what stands in the yards fits its buffers", w.fx.yard.over === 0 && w.fx.about.over === 0, { most: w.most, over: [w.fx.yard.over, w.fx.about.over] });
    w.end();
}

{
    const w = world("cold"), end = MAIN.ash.length - 1, m = w.quests.main, was = [m.cold, m.ash];
    m.cold = MAIN.cold.length; m.ash = end; for (const b of Object.values(w.j.st)) { b.off = true; b.late = true; }
    w.M._poke(); w.M._choose("cold"); const v = w.M.view, before = [v.kind, v.title, v.what];
    m.ash = end + 1; w.M._poke(); w.M._choose("cold"); const after = [v.kind, v.title];
    m.cold = was[0]; m.ash = was[1]; w.end();
    check("home again, the card names the last thing to do, and rests only after the ending", before[0] === "end" && /First Stone/.test(before[2]) && after[0] === "free", { before, after });
}

{
    const w = world("cold"), M = w.M, S = w.S, lit = w.progression.isShrineLit, said = [], freed = S.freed;
    w.progression.isShrineLit = () => true; const at = (n) => { S.freed = () => n; M._chapter = ""; const i = log.length; w.quests.main.cold = Math.max(1, w.quests.main.cold); M._open("cold"); said.push(since(i, "mission:chapter").map((c) => c.line)[0]); };
    at(0); at(3); at(6); S.freed = freed; w.progression.isShrineLit = lit; w.end();
    check("the chapter card says what is true of the land now", /have six/.test(said[0]) && /^4 of 7/.test(said[1]) && /All seven/.test(said[2]), said);
}

/* ------------------------------------------- one goal, and what waits its turn */
if (want("goal")) {
    const w = world("cold"), v = w.M.view, i0 = log.length;
    check("a new game says why before it asks for anything", v.title === "Take back the seven anchors" && v.why.length > 10 && v.state === "ride", { t: v.title, why: v.why });
    for (const k in OFFERS) check(k + ": not known at the start", !w.M.known(k));
    const a = w.shrine.positions[0];
    w.go(a.x, a.z, 5); for (let i = 0; i < 40; i++) w.tick();
    check("the first anchor opens the chapter, and someone says what the mission is", since(i0, "mission:chapter").length === 1 && since(i0, "dialogue").some((d) => /anchors/i.test(d.lines.join(" "))) && since(i0, "dialogue")[0].id === "echo.cold.1", since(i0, "dialogue").map((d) => d.id));
    check("from then on the goal is the first stronghold", v.kind === "anchor" && v.where === "Rimefast" && v.dist > 100, { title: v.title, what: v.what, dist: Math.round(v.dist) });
    check("the line under the title is the mission's, at the same moment", w.quests.tracked.tracker === v.what, [w.quests.tracked.tracker, v.what]);
    const wp = w.quests.waypoint, p = w.S.pos("shrine_e");
    check("and the marker stands on it", !!wp && Math.hypot(wp.x - p.x, wp.z - p.z) < 1, wp);
    for (const id of ["shrine_e", "shrine_ne", "shrine_nw", "shrine_w"]) w.progression._touchShrines && (w.progression.shrinesLit ? 0 : 0);
    // walking away and dying: the job done stays done
    w.quests.main.cold = 3; w.go(p.x + 60, p.z, 12); w.tick(); w.tick();
    let n = 0; while (w.S.live && w.S.live.n < 1 && n++ < 3000) { const g = w.S.goal; ride(w, g.x, g.z, 12.4); }
    const at = w.S.live && w.S.live.n;
    w.tick(); w.tick();
    check("and during the siege too", w.quests.tracked.tracker === v.what && v.what === w.S.what, [w.quests.tracked.tracker, v.what, w.S.what]);
    w.go(p.x + 300, p.z, 12); for (let i = 0; i < 200; i++) w.tick();
    const left = !w.S.live; const save = JSON.parse(JSON.stringify({ v: 1, done: w.S.done }));
    w.go(p.x + 90, p.z, 12); w.tick(); w.tick();
    check("ridden away from, it goes on from the job it was at", at === 1 && left && w.S.live && w.S.live.n === 1, { at, left, now: w.S.live && w.S.live.n, save: save.done.cold });
    w.end();
}

/* --------------------------------- every anchor free, and not strong enough yet */
if (want("goal")) {
    const at = MAIN.ash.findIndex((q) => q.rule.type === "boss" && q.rule.kind === "realm"), w = world("ash", at);
    const lit = w.progression.isShrineLit.bind(w.progression); w.progression.isShrineLit = (r, id) => r === "ash" || lit(r, id);
    const old = w.bosses.meetsFloor; w.bosses.meetsFloor = () => false; w.quests.bossUnlocked = () => true; w.quests.main.ash = at; w.quests._dirty = true;
    Object.defineProperty(w.j, "following", { get: () => false });          // his story is set aside
    w.go(0, 60, 0); for (let i = 0; i < 600; i++) w.tick();
    const st = w.M.step, V = w.M.view, T = w.quests.tracked;
    check("too weak for the Warden with no anchor left: the words are the marker's own", !!st && st.rule.type === "boss" && w.M.target === "" && V.what === T.tracker && /level/i.test(V.what),
        { step: st && st.id, target: w.M.target, what: V.what, line: T.tracker, kind: V.kind, state: V.state, follow: w.j.following, call: w.j.calling, tj: !!T.journey, step2: T.stepId });
    w.bosses.meetsFloor = old; w.end();
}

/* ---------------------------- fallen in the yard: its words are not true any more */
if (want("goal")) {
    const { installDom, Element } = await import("./node_dom_shim.mjs"); installDom();
    // "a b" selectors, as in qa_ui_node.mjs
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
    const { Dialogue } = await import("../src/ui/dialogue.js");
    const D = new Dialogue({ bus, getRealm: () => "sand" }); D.stage = { on: () => false, add: () => {} };
    bus.emit("dialogue", { speaker: "The Echo", lines: ["Stay by the anchor"], id: "mission.hold.sand.shrine_se", aside: true });
    bus.emit("dialogue", { speaker: "The Echo", lines: ["Another"], id: "mission.offer.caches" });
    const had = D.queue.length; bus.emit("stronghold:lost", { realm: "sand", id: "shrine_se" });
    check("words about a stronghold go when it throws the rider out, others stay", had === 2 && D.queue.length === 1 && D.queue[0].id === "mission.offer.caches", { had, left: D.queue.map((q) => q.id) });
    D.dispose();
}

/* ------------------------------------------- a Warden comes up in the middle */
if (want("goal")) {
    const w = world("cold", 3), p = w.S.pos("shrine_e"), was = w.bosses.state;
    w.go(p.x + 60, p.z, 12); w.tick(); w.tick();
    const on = !!w.S.live; Object.defineProperty(w.bosses, "state", { configurable: true, writable: true, value: "live" }); w.tick(); w.tick();
    const one = !w.S.live && w.M.view.kind === "warden"; w.bosses.state = was; w.tick(); w.tick();
    check("a Warden who comes up during a siege has the floor alone, and the siege waits", on && one && !!w.S.live, { on, one, back: !!w.S.live });
    w.end();
}

/* ------------------------------------------------------------- old saves */
if (want("save")) {
    const w = world("cold", 5);
    const P = w.progression, c = w.character;
    for (const id of ["shrine_e", "shrine_ne", "shrine_nw"]) { P._light ? P._light(id) : 0; }
    const lit = P.shrines || P.lit || null; void lit; void c;
    w.S._load(undefined); w.S._load({ v: 9, done: "x" }); w.S._load({ done: { cold: { shrine_w: 99, nowhere: 3 }, moon: 1 } });
    check("a damaged or missing save section is taken quietly", w.S.done.cold.shrine_w === HOLDS.cold.shrine_w.phases.length && w.S.done.cold.nowhere === undefined, w.S.done);
}

/* -------------------------------------------------------- dt 0, and memory */
if (want("frame")) {
    const w = world("cold", 3), p = w.S.pos("shrine_nw");
    w.go(p.x + 40, p.z, 12); w.tick(); w.tick();
    const a = JSON.stringify([w.M.view, w.S.goal, w.S.t, w.S.things, w.S._a]);
    for (let i = 0; i < 50; i++) { w.S.update(0); w.M.update(0); }
    check("dt 0 changes nothing", a === JSON.stringify([w.M.view, w.S.goal, w.S.t, w.S.things, w.S._a]));
    if (globalThis.gc) {
        const far = world("cold", 3); far.go(0, 60, 0); for (let i = 0; i < 60; i++) far.tick();
        const run = (n) => { for (let i = 0; i < n; i++) { far.S.update(DT); far.M.update(DT); } };
        run(20000); gc(); const h = process.memoryUsage().heapUsed; run(20000); const b = (process.memoryUsage().heapUsed - h) / 20000;
        check("a steady frame allocates nothing (under 8 bytes)", b < 8, +b.toFixed(1));
    }
}
void SIEGE;
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
