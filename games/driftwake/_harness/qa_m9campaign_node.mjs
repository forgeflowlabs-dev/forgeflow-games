/**
 * M9 LANE CAMPAIGN: the second acts, their gate, their eleven activities, talk
 * on the ride, old saves. Run with OLD=<dir of an older src> to see it fail there.
 */
import { register } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { build } from "./sim_world.mjs";
import { bus } from "../src/quests/events.js";
import { MAIN as CHAIN } from "../src/quests/questData.js";
void register;

const REALMS = ["cold", "sand", "ash"], DT = 1 / 60;
let fails = 0;
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const check = (name, ok, info) => { if (!ok) fails++; console.log((ok ? "PASS " : "FAIL ") + name + "  " + JSON.stringify(info === undefined ? "" : info)); };
const want = (id) => !only || only.test(id);

const J = await import("../src/quests/journeys.js");
const haveActs = !!J.BOOKS && existsSync(new URL("../src/quests/journeysText2.js", import.meta.url));
if (!haveActs) { check("the game has second acts", false, "no BOOKS"); process.exit(1); }
const { Journeys, BOOKS, SECOND } = J;
const { ACTS2, PANEL2 } = await import("../src/quests/journeysText2.js");
const { KINDS, MORE, MK } = await import("../src/quests/journeysMore.js");
const { UNLOCK_INDEX } = await import("../src/quests/questSystem.js").then((m) => ({ UNLOCK_INDEX: m.UNLOCK_INDEX }));
void UNLOCK_INDEX;

const log = [];
for (const e of ["dialogue", "journey:open", "journey:part", "journey:choice", "activity:start", "activity:touch", "activity:trouble", "activity:done", "quest:complete"]) bus.on(e, (p) => log.push([e, p]));
const since = (i, e) => log.slice(i).filter((q) => q[0] === e).map((q) => q[1]);

function world(realm, at, opt = {}) {
    const w = build(); w.addActivities();
    const j = w.j = new Journeys(w.mctx);
    if (!opt.gate) { w.encounters.update = () => {}; w.bosses.questGate = () => false; w.bosses.update = () => {}; }
    if (realm !== "cold") { w.progression.realmsUnlocked.push(realm); w.enterRealm(realm); }
    if (opt.save !== undefined) { w.quests.main[realm] = at; j._load(opt.save); }
    const c = w.character, E = w.enemies;
    let air = false;
    Object.defineProperty(c, "speed", { configurable: true, get: () => w._v || 0 });
    Object.defineProperty(c, "airborne", { configurable: true, get: () => air, set: () => {} });
    w.air = (v) => { air = v; };
    w.go = (x, z, v) => { const dx = x - c.position.x, dz = z - c.position.z; c.position.x = x; c.position.y = w.terrain.heightAt(x, z); c.position.z = z; c.velocity.x = dx / DT; c.velocity.z = dz / DT; w._v = v; };
    w.tick = (dt = DT) => {
        w.mctx.landmarks.update(dt); w.quests.update(dt);
        if (w.sterile !== false) for (let i = 0; i < E.alive.length; i++) if (E.alive[i]) E.despawn(E.id[i]);
    };
    for (let i = 0; i < 40; i++) w.tick();
    if (opt.save === undefined) { w.quests.main[realm] = at; w.quests._dirty = true; }
    return w;
}
/** One tick toward (x, z), turning no faster than a board does. */
function ride(w, x, z, v) {
    const c = w.character.position, dx = x - c.x, dz = z - c.z, l = Math.hypot(dx, dz) || 1;
    const want_ = Math.atan2(dx, dz), step = 2.4 * DT;
    let h = w._h === undefined ? want_ : w._h, d = want_ - h; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    h += Math.max(-step, Math.min(step, d)); w._h = h;
    // too tight: let the turn finish
    const s = Math.abs(d) > 1.2 && l < 12 ? v * 0.75 : v;
    w.go(c.x + Math.sin(h) * s * DT, c.z + Math.cos(h) * s * DT, s); w.tick();
}
/** Play what is running as a fair rider would. @returns seconds or -1 */
function play(w, max = 260, v = 12.2) {
    const A = w.j.acts, o = { x: 0, z: 0 }, c = w.character.position;
    let t = 0, k = 0, up = 0, spin = 1;
    const n0 = A.kind;
    for (; t < max; t += DT) {
        if (!A.on || A.kind !== n0) return t;
        const g = A.goal, M = A.marks, d = Math.hypot(g.x - c.x, g.z - c.z);
        if (up > 0) { up -= DT; if (up <= 0) w.air(false); }
        switch (A.kind) {
            case "leap": { if (d < 9 && d > 3 && up <= 0 && k <= 0) { w.air(true); up = 0.7; k = 1.2; } k -= DT; ride(w, g.x, g.z, v); break; }
            case "front": { let near = 1e9; for (let i = 0; i < 6; i++) if (M[i * MK + 2] === 0) near = Math.min(near, M[i * MK + 5] - A._along); if (near < 6 && up <= 0) { w.air(true); up = 0.9; } ride(w, g.x, g.z, v); break; }
            case "search": { let q = A.have * MK; ride(w, M[q], M[q + 1], v); break; }
            case "turn": { if (d > 13) { ride(w, g.x, g.z, v); break; } const a = Math.atan2(c.x - g.x, c.z - g.z) + 0.7 * spin; ride(w, g.x + Math.sin(a) * 8, g.z + Math.cos(a) * 8, 9.5); break; }
            case "raid": ride(w, g.x, g.z, v); break;
            case "ride": ride(w, A.it.x, A.it.z, 14); break;
            case "loop": { if (d > 13) { ride(w, g.x, g.z, v); break; } const a = Math.atan2(c.x - g.x, c.z - g.z) + 0.7; ride(w, g.x + Math.sin(a) * 7, g.z + Math.cos(a) * 7, 9.5); break; }
            default: ride(w, g.x, g.z, v);
        }
    }
    w.air(false);
    if (process.env.DBG) console.log('STUCK', A.kind, A.have, A.need, 'tow', A.tn, A.goal, [c.x, c.z], A.home, [...A.marks].slice(0, A.mn * MK).map((v) => +v.toFixed(1)).join(' '));
    return -1;
}

/* ---------------------------------------------------------------- words */
if (want("W")) {
    const keys = Object.keys(ACTS2), ids = keys.flatMap((k) => ACTS2[k].parts.map((p) => p.id)), bad = [];
    for (const k of keys) for (const p of ACTS2[k].parts) {
        for (const f of ["open", "close", "strange"]) if (p[f] && p[f].length > 3) bad.push(p.id + "." + f);
        for (const l of [...(p.during || []), ...(p.trouble || []), ...Object.values(p.when || {}).map((q) => q.line)]) if (l.length > 105) bad.push(p.id + " long");
        if (p.kind !== "meet" && p.kind !== "choice" && !(PANEL2[p.kind] || ["hold", "carry", "chase", "ride", "cut"].includes(p.kind))) bad.push(p.id + " no panel");
        if (p.kind !== "meet" && p.kind !== "choice" && !(p.trouble && p.open && p.close)) bad.push(p.id + " no words");
    }
    check("W1 three acts of seven parts, unique ids, short lines, a panel and words for each kind", keys.length === 3 && keys.every((k) => ACTS2[k].parts.length === 7) && new Set(ids).size === 21 && !bad.length, bad);
    const sets = keys.map((k) => ACTS2[k].parts.map((p) => p.kind).filter((q) => KINDS[q]));
    const set = keys.map((k, i) => sets[i].filter((q) => !sets.some((o, n) => n !== i && o.includes(q))));
    check("W2 each land has at least two kinds of play the others do not", set.every((s) => s.length >= 2), set);
    const src = ["journeys", "journeysMore", "journeysText2", "journeysProps", "wayside"].map((f) => { const u = new URL("../src/quests/" + f + ".js", import.meta.url); return existsSync(u) ? readFileSync(u, "utf8") : ""; }).join("");
    check("W3 no Math.random", !/Math\.random/.test(src));
}

/* ----------------------------------------------------- the acts, played */
for (const [n, r] of REALMS.entries()) {
    if (!want("A" + r)) continue;
    const b = SECOND[r], B = BOOKS[b], idx = CHAIN[r].findIndex((s) => s.id === B.after);
    const w = world(r, idx), j = w.j;
    j.st[r] = { part: 6, choice: BOOKS[r].parts[5].options[n % 2].id, met: true, off: false, late: false };
    for (let i = 0; i < 5; i++) w.tick();
    const shut = !j.opened(b) && !w.quests.bossUnlocked(r, "realm");
    w.quests.main[r] = idx + 1; w.quests._dirty = true;
    const i0 = log.length; w.tick(); w.tick();
    const open = j.opened(b) && j.following && since(i0, "journey:open").some((p) => p.id === B.id);
    const held = !w.quests.bossUnlocked(r, "realm");
    check("A1 " + r + ": the sixth stone opens the act, the tracker follows it, and the last Warden waits", shut && open && held && !!w.quests.tracked.journey, { shut, open, held, tracked: w.quests.tracked.journey && w.quests.tracked.journey.part });
    const parts = []; let ok = true;
    while (j.st[b].part < 6 && ok) {
        const p0 = j.st[b].part, i1 = log.length; let u = 0, go = 0;
        while (j.st[b].part === p0) {
            if (j.acts.on) { const s = play(w); if (s < 0) { ok = false; break; } u += s; continue; }
            const p = w.quests.waypoint; ride(w, p.x, p.z, 12.5); go += DT; if (go > 120) { ok = false; break; }
        }
        parts.push(B.parts[p0].kind + " " + go.toFixed(0) + "+" + u.toFixed(0) + "s x" + since(i1, "activity:trouble").length);
    }
    j.auto = "ab"[n % 2];
    for (let u = 0; ok && u < 60 && !j.finished(b); u += DT) { const p = j._stops ? j._stops[0] : w.quests.waypoint, c = w.character.position; if (Math.hypot(p.x - c.x, p.z - c.z) > 6) ride(w, p.x, p.z, 11); else { w.go(c.x, c.z, 0); w.tick(); } }
    const o = j.option(b);
    check("A2 " + r + ": every part can be played by riding to where it points, and it ends in a choice", ok && !!o, { parts, choice: o && o.id });
    if (!o) continue;
    const f = Object.keys(o.fx)[0];
    check("A3 " + r + ": the choice gives its gift and the Warden may come", typeof w.mctx.mods[f] === "number" && w.mctx.mods[f] !== 1 && w.quests.bossUnlocked(r, "realm"), [f, w.mctx.mods[f]]);
    const when = B.parts.find((p) => p.when);
    if (when) check("A4 " + r + ": the first journey's choice is answered in the act", since(i0, "dialogue").some((p) => p.lines[0] === when.when[j.st[r].choice].line), when.id);
    const blob = JSON.parse(JSON.stringify(j._save())), w2 = world(r, idx + 1, { save: blob });
    check("A5 " + r + ": it survives a save and nothing is asked twice", w2.j.option(b) === o && !w2.j.following && w2.quests.bossUnlocked(r, "realm"), blob[b]);
}

/* ------------------------------------------------------------ old saves */
if (want("O")) {
    const old = (part, choice) => ({ v: 1, cold: { part, choice, met: part > 0, off: false }, sand: { part: 0, choice: "", met: false, off: false }, ash: { part: 0, choice: "", met: false, off: false } });
    const a = world("cold", 6, { save: old(6, "deliver") });
    check("O1 a save already at the Warden keeps its Warden and its tracker; the act is only on offer", a.quests.bossUnlocked("cold", "realm") && !a.quests.tracked.journey && a.j.st.cold2.late === true, a.j.st.cold2);
    const p = a.j._stops && a.j._stops[0];
    if (p) for (let i = 0; i < 3600 && a.j.st.cold2.off; i++) ride(a, p.x, p.z, 12);
    check("O2 and it begins when its rider is met, still without holding the Warden back", !!p && !a.j.st.cold2.off && a.j.following && a.quests.bossUnlocked("cold", "realm"), a.j.st.cold2);
    const again = world("cold", 6, { save: JSON.parse(JSON.stringify(a.j._save())) });
    check("O3 `late` is remembered", again.j.st.cold2.late === true && again.quests.bossUnlocked("cold", "realm"), again.j._save().cold2);
    const b = world("cold", 4, { save: old(6, "keep") });
    check("O4 a save from before that point gets the act when it comes to it", b.j.st.cold2.late === false && !b.quests.bossUnlocked("cold", "realm"), b.j.st.cold2);
    const e = world("cold", 8, { save: undefined === 1 ? null : null });
    check("O5 a save with no journeys at all, past the land, owes nothing", e.j.st.cold2.late === true && e.quests.bossUnlocked("cold", "realm"), e.j.st.cold2);
    const junk = [7, "x", [], { cold2: 3 }, { cold2: { part: 99 } }, { cold2: { choice: "zz", part: -4 } }];
    let threw = ""; for (const v of junk) try { b.j._load(v); b.tick(); } catch (err) { threw += err.message; }
    check("O6 broken save data never throws", !threw, threw);
}

/* ------------------------------------------------ nobody stands and waits */
if (want("T")) {
    const w = world("cold", 5), j = w.j, D = w.mctx.dialogue = { current: null, queue: [] };
    j.st.cold.part = 1; j.st.cold.met = true;
    for (let i = 0; i < 90; i++) w.tick();
    const at = { ...j._stops[0] };
    for (let i = 0; i < 1800 && !j.acts.on; i++) ride(w, at.x, at.z, 12);
    for (let i = 0; i < 30000 && j.acts.on; i++) ride(w, j.acts.it.x, j.acts.it.z, 14);
    D.current = { id: "journey.sera.2.close" };                                  // still talking
    const i0 = log.length; for (let i = 0; i < 40; i++) w.tick();
    const next = j._part && j._part.id, p = w.quests.waypoint, c = w.character.position, far = Math.hypot(p.x - c.x, p.z - c.z);
    check("T1 a part done, the next is on the marker at once while they are still speaking", next === "sera.3" && !!p && far > 60, { next, far: Math.round(far) });
    check("T2 and whoever speaks rides beside you until the place is near", j._with === true, j._with);
    let t = 0; for (; t < 40 && !j.acts.on; t += DT) ride(w, j._stops[0].x, j._stops[0].z, 12.5);
    check("T3 arriving starts it, speaking or not", j.acts.on && !j._with && since(i0, "activity:start").length <= 1, { t: +t.toFixed(1) });
}

/* ----------------------------------------------------------- the way home */
if (want("E")) {
    const { HOME, VOICE } = await import("../src/quests/journeysHome.js"), H = HOME.home, bad = [];
    for (const p of H.parts) {
        for (const l of [...(p.open || []), ...(p.close || []), ...(p.trouble || []), ...(p.during || []).map((q) => Array.isArray(q) ? q[1] : q), ...Object.values(p.when || {}).map((q) => q.line)]) if (l.length > 150) bad.push(p.id + " long");
        if (!VOICE[p.by]) bad.push(p.id + " nobody leads it");
        if (p.when) for (const k of Object.keys(p.when)) if (!BOOKS[p.whenOf].parts.at(-1).options.some((o) => o.id === k)) bad.push(p.id + " " + k);
        if (KINDS[p.kind] && !PANEL2[p.kind]) bad.push(p.id + " no panel");
    }
    check("E1 the way home: words, a leader for each part, and it answers real choices", !bad.length && H.parts.length === 6, bad);
    const all = (part) => ({ cold: { part: 6, choice: "deliver" }, sand: { part: 6, choice: "truth" }, ash: { part: 6, choice: "quiet" }, cold2: { part: 7, choice: "wall", late: false }, sand2: { part: 7, choice: "roofs", late: false }, ash2: { part: 7, choice: "out", late: false }, home: { part, choice: "", met: false, off: false } });
    const w = world("cold", 8, { save: all(0) }), j = w.j, q = w.quests;
    q.main.ash = 4; w.tick(); const shut = !j.opened("home") && j.book !== "home";
    q.endingEligible = () => true; q.main.sand = 6; q.main.ash = 5; if (!w.progression.realmsUnlocked.includes("ash")) w.progression.realmsUnlocked.push("sand", "ash"); q._dirty = true;
    const S0 = w.shrine.positions[0], c = w.character.position, back = { x: c.x, z: c.z };
    c.x = S0.x; c.z = S0.z; for (let i = 0; i < 30; i++) w.tick();
    check("E2 the last Warden's fall opens it, and the ending waits for it", shut && j.book === "home" && j.following && !q._endingTouched && !q.endingSeen, { shut, book: j.book });
    c.x = back.x; c.z = back.z;
    const parts = []; let ok = true; const i0 = log.length;
    while (j.st.home.part < 5 && ok) {
        const p0 = j.st.home.part, i1 = log.length; let u = 0, go = 0;
        while (j.st.home.part === p0) {
            if (j.acts.on) { const s = play(w); if (s < 0) { ok = false; break; } u += s; continue; }
            const p = q.waypoint; ride(w, p.x, p.z, 12.5); go += DT; if (go > 120) { ok = false; break; }
        }
        parts.push(H.parts[p0].kind + " " + go.toFixed(0) + "+" + u.toFixed(0) + "s x" + since(i1, "activity:trouble").length);
    }
    const said = since(i0, "dialogue"), who = new Set(said.map((s) => s.speaker));
    check("E3 every part can be ridden, all four speak, and earlier choices are answered", ok && who.size >= 4 && ["home.2", "home.3", "home.4"].every((id, i) => said.some((s) => s.lines[0] === H.parts[i + 1].when[["wall", "roofs", "out"][i]].line)), { parts, who: [...who] });
    j.auto = "a";
    for (let u = 0; ok && u < 60 && !j.finished("home"); u += DT) { const p = j._stops ? j._stops[0] : q.waypoint; if (Math.hypot(p.x - c.x, p.z - c.z) > 6) ride(w, p.x, p.z, 11); else { w.go(c.x, c.z, 0); w.tick(); } }
    check("E4 one last choice, and then the ending may begin", j.finished("home") && j.endingFree(), j.st.home);
    const W1 = q.waypoint; for (let i = 0; i < 1200 && j._ph === "bye"; i++) w.tick();
    check("E5 the marker goes back to the first stone", !!q.waypoint && Math.hypot(q.waypoint.x - S0.x, q.waypoint.z - S0.z) < 2, { W1: W1 && W1.label, now: q.waypoint && q.waypoint.label });
    const o = world("cold", 8, { save: undefined });
    o.quests.main.ash = 5; const old = all(0); delete old.home; o.j._load(old); o.tick();
    check("E6 a save already past the third Warden may end at once; the way home is only on offer", o.j.st.home.late === true && o.j.endingFree() && !o.j.following, o.j.st.home);
    o.quests.endingSeen = true; o.j._load(old); for (let i = 0; i < 5; i++) o.tick();
    check("E7 and one that has seen the ending is not asked", !o.j.opened("home") && o.j.book !== "home", o.j.book);
}

/* ------------------------------------------- help sent into the last fight */
if (want("H")) for (const r of REALMS) {
    const b2 = SECOND[r], act = BOOKS[b2], keys = act.parts[act.parts.length - 1].options.map((o) => o.id), at = r === "cold" ? 6 : 4;
    for (const pick of keys) {
        const w = world(r, at, { save: { [b2]: { part: act.parts.length, choice: pick } } }), j = w.j, c = w.character, B = w.bosses;
        const opt = j.option(b2), kind = opt && opt.aid;
        w.mctx.bosses.state = "live"; w.mctx.bosses.kind = "realm"; B.ax = c.position.x; B.az = c.position.z;
        c.health = c.healthMax * 0.3; c.mana = c.manaMax * 0.1; w.progression.dead = false;
        let t = 0; for (; t < 40 && !j.aid.on; t += DT) j._help(DT, r, B);
        const h0 = c.health, m0 = c.mana, off = Math.hypot(j.aid.x - c.position.x, j.aid.z - c.position.z);
        c.position.x = j.aid.x; c.position.z = j.aid.z; j._help(DT, r, B);
        const dh = (c.health - h0) / c.healthMax, dm = (c.mana - m0) / c.manaMax;
        check("H1 " + r + "/" + pick + ": the choice sends " + kind + " into the fight, to be ridden for", !!kind && t > 5 && t < 40 && off > 8 && (kind === "heal" ? dh > 0.1 && dm === 0 : dm > 0.3 && dh === 0) && !j.aid.on, { t: +t.toFixed(1), off: Math.round(off), dh: +dh.toFixed(2), dm: +dm.toFixed(2) });
        let miss = 0; for (let i = 0; i < 60 / DT; i++) { j._help(DT, r, B); if (j.aid.on) miss++; }
        check("H2 " + r + "/" + pick + ": it comes again, and does not lie there for good", miss > 0 && miss * DT < 45, +(miss * DT).toFixed(1));
        B.state = "idle"; j._help(DT, r, B);
        check("H3 " + r + "/" + pick + ": gone with the fight", !j.aid.on, "");
        B.kind = "mini"; B.state = "live"; for (let i = 0; i < 40 / DT; i++) j._help(DT, r, B);
        check("H4 " + r + "/" + pick + ": only for the land's last Warden", !j.aid.on, "");
    }
}

/* ---------------------------------------------------------- the Deep Call */
if (want("D")) for (const r of REALMS) {
    const { DEEP } = await import("../src/quests/journeysText2.js");
    const b2 = SECOND[r], at = r === "cold" ? 8 : 6, w = world(r, at, { save: { [r]: { part: 9, off: true }, [b2]: { part: 9, off: true, late: true } } }), j = w.j, B = w.mctx.bosses;
    for (const k of Object.keys(j.st)) j.st[k].off = true;
    for (let i = 0; i < 60; i++) w.tick();
    check("D1 " + r + ": nothing calls before the ending", !j.calling && j._call === "", j._call);
    w.quests.endingSeen = true;
    let called = null; const fake = { recall: (k, n) => { called = [k, n]; B.state = "pending"; return true; } };
    B.recall = fake.recall; if (B.state !== "idle") B.state = "idle";
    for (let i = 0; i < 120; i++) w.tick();
    const W = w.quests.waypoint, a = j._callAt && j._callAt[0];
    check("D2 " + r + ": after it the land calls, and the call is on the map", j._call === "go" && !!W && !!a && Math.hypot(W.x - a.x, W.z - a.z) < 1 && W.label === DEEP.title, { call: j._call, label: W && W.label });
    for (let i = 0; i < 6000 && !j.acts.on; i++) ride(w, a.x, a.z, 12);
    check("D3 " + r + ": arriving starts the harder ride", j.acts.on && j.acts.kind === DEEP[r].kind && j.acts.hard === 1, { kind: j.acts.kind, hard: j.acts.hard });
    const u0 = w.mctx.undertow; void u0;
    j.acts._done(); for (let i = 0; i < 600 && !called; i++) w.tick();
    check("D4 " + r + ": then its Warden rises again, above the rider", !!called && called[0] === "realm" && called[1] >= 2 && j._call === "boss", called);
    const m0 = w.mctx.mods ? w.mctx.mods[DEEP[r].fx[0]] : 0;
    B.state = "idle"; bus.emit("boss:killed", { realm: r, kind: "realm", key: "x", recall: true, seconds: 50 });
    const sv = JSON.parse(JSON.stringify(j._save()));
    check("D5 " + r + ": settled, counted, saved, and it leaves a mark", j.deep[r] === 1 && sv.deep && sv.deep[r] === 1, { deep: j.deep, m0, m1: w.mctx.mods && w.mctx.mods[DEEP[r].fx[0]] });
    j.deep[r] = DEEP.of; check("D6 " + r + ": three and no more", !j.calling, "");
    j._load({ deep: { cold: 99, sand: -4, ash: "x" } }); check("D7 " + r + ": bad numbers are put right", j.deep.cold === DEEP.of && j.deep.sand === 0 && j.deep.ash === 0, j.deep);
}

/* ------------------------------------------------------------- the wayside */
if (want("S")) {
    const { POSTS } = await import("../src/quests/waysideText.js");
    check("S0 eight posts a land, short and plain", REALMS.every((r) => POSTS[r].lines.length === 8 && POSTS[r].lines.every((l) => l.length < 90)), "");
    for (const r of REALMS) {
        const w = world(r, r === "cold" ? 8 : 6, { save: null }), j = w.j, W = j.wayside, met = [], done = [];
        for (const k of Object.keys(j.st)) j.st[k].off = true;
        bus.on("wayside:met", (p) => met.push(p)); bus.on("wayside:done", (p) => done.push(p));
        let i = 0; const N = 300 / DT;
        for (; i < N; i++) { const q = i * DT * 12 / 260; ride(w, Math.sin(q) * 260, Math.cos(q) * 260 * (0.75 + 0.2 * Math.sin(q * 1.7)), 12.5); }
        const by = {}; for (const m of met) by[m.kind] = (by[m.kind] || 0) + 1;
        check("S1 " + r + ": five minutes of open riding meet something every 18 to 30 s", met.length >= 10 && met.length <= 17, { met: met.length, by });
        check("S2 " + r + ": of at least three kinds", Object.keys(by).length >= 3, by);
        // a post is read by riding past it, once each, in order
        W.clear(); W.turn = 0; W.read[r] = 0; W.kind = "post"; W.on = true; W.t = 0; W.x = w.character.position.x; W.z = w.character.position.z;
        const n = log.length; W.post(DT, w.character, 0, r);
        const said = since(n, "dialogue")[0];
        check("S3 " + r + ": a post tells its line and pays", !!said && said.lines[0] === POSTS[r].lines[0] && W.read[r] === 1 && !W.on, said);
        W.kind = "over"; W.on = true; w.air(false); W.over(DT, w.character, 1, r); const low = W.on; w.air(true); W.over(DT, w.character, 1, r);
        check("S4 " + r + ": the high lamp is only taken from the air", low && !W.on, ""); w.air(false);
        const at = JSON.stringify([W.next, W.t, W.on]); W.update(0, r); W.update(0, r);
        check("S5 " + r + ": dt 0 changes nothing", JSON.stringify([W.next, W.t, W.on]) === at, "");
        // people talk through most rides: something may still turn up
        W.clear(); const had = w.mctx.dialogue; w.mctx.dialogue = { current: {}, queue: [] };
        const m0 = met.length;
        for (let k = 0; k < 60 / DT; k++) { const q = (i + k) * DT * 12 / 260; ride(w, Math.sin(q) * 260, Math.cos(q) * 260 * (0.75 + 0.2 * Math.sin(q * 1.7)), 12.5);}
        w.mctx.dialogue = had;
        const during = met.slice(m0).map((m) => m.kind);
        check("S7 " + r + ": while someone talks, things still turn up, but never a post with words of its own", during.length >= 1 && !during.includes("post"), during);
        // and what does have words is not used up by them
        W.clear(); const m1 = met.length;
        for (let k = 0; k < 60 / DT && met.length === m1; k++) { const q = (i + k) * DT * 12 / 260; ride(w, Math.sin(q) * 260, Math.cos(q) * 260 * (0.75 + 0.2 * Math.sin(q * 1.7)), 12.5); }
        check("S8 " + r + ": the first quiet moment after talk brings a post", met.length > m1 && met[m1].kind === "post", met[m1]);
        j._held = true; const was = met.length; for (let k = 0; k < 40 / DT; k++) { w._v = 12; W.update(DT, r); }
        check("S6 " + r + ": nothing turns up while the game holds the rider", met.length === was, "");
    }
}

/* ------------------------------------------------------- loose and solid */
if (want("L")) {
    const { WorldField } = await import("../src/world/wondersField.js");
    check("L1 the field has loose stones", typeof WorldField.prototype._knock === "function", "");
    if (WorldField.prototype._knock) {
        const F = Object.create(WorldField.prototype), c = { position: { x: 0, y: 0, z: -3 }, velocity: { x: 0, y: 0, z: 12 }, airborne: false };
        F.ctx = { character: c }; F.terrain = { heightAt: () => 0 }; F._P = { array: new Float32Array(32), addUpdateRange() {}, needsUpdate: false };
        for (let i = 0; i < 4; i++) F._P.array[i * 4 + 1] = 0.5; F._P.array[20] = 7;
        F.items = [[0, 0, 7, 0, 4, 0, 0, "brash", 0, 1]]; F.loose = Float32Array.from([0, 0, 0.6, 0.5, 0, 4]); F.looseN = 1; F._fly = new Float64Array(60).fill(-1); F._flying = 0; F._dt = DT; F.stats = { kicked: 0 };
        let top = 0; for (let i = 0; i < 240; i++) { c.position.z += c.velocity.z * DT; F._knock(); top = Math.max(top, F._P.array[1]); }
        check("L2 the board knocks it up and on, it comes down lower and stays", F.stats.kicked === 1 && top > 0.8 && F._P.array[1] < 0.35 && F._P.array[2] > 1 && F._flying === 0 && F._P.array[20] === 7, { top: +top.toFixed(2), y: +F._P.array[1].toFixed(2), z: +F._P.array[2].toFixed(2) });
    }
}

/* -------------------------------------------------- steady cost, dt 0 */
if (want("F")) {
    for (const [r, kind] of [["cold", "front"], ["sand", "convoy"], ["ash", "vents"], ["cold", "gather"], ["ash", "lure"]]) {
        const w = world(r, 0), j = w.j, A = j.acts, S = w.mctx.landmarks.instances[3];
        const a = j._clear(S.x + 30, S.z), z = j._clear(a.x * 0.4 + 60, a.z * 0.4);
        A.start({ kind, realm: r, stops: [a, z] }); j._owner = "part"; j._part = BOOKS[SECOND[r]].parts.find((p) => p.kind === kind); j.book = SECOND[r]; j._during = 9; j._bad = 0;
        w.go(a.x, a.z, 0); for (let i = 0; i < 900 && A.phase === "wait"; i++) A.update(DT);
        const c = w.character; for (let i = 0; i < 400; i++) A.update(DT);
        const snap = () => JSON.stringify([[...A.marks], A.goal, A.meter, A.s, A.have, [...A.glow]]), s0 = snap(); A.update(0); A.update(0);
        const same = snap() === s0;
        const run = () => { for (let i = 0; i < 3000; i++) { const q = i * 0.01; c.position.x = a.x + Math.sin(q) * 30; c.position.z = a.z + Math.cos(q) * 30; A.update(1e-4); } };
        for (let i = 0; i < 6; i++) run(); if (process.env.HP) { const { Session } = await import("node:inspector"); const S1 = new Session(); S1.connect(); S1.post("HeapProfiler.startSampling", { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); run(); S1.post("HeapProfiler.stopSampling", (e, q) => { const out = []; const rec = (nd) => { if (nd.selfSize > 20000) out.push([nd.callFrame.functionName, nd.callFrame.url.split("/").pop(), nd.callFrame.lineNumber + 1, nd.selfSize]); nd.children.forEach(rec); }; rec(q.profile.head); console.log(kind, JSON.stringify(out)); }); S1.disconnect(); }
        // the last four of 24 rounds count: on a busy machine code is only settled up to nine rounds after the
        // first forced collection, and until then decimals are boxed (192 bytes a frame); a real allocation stays
        let per = 1e9; for (let k = 0; k < 24; k++) { if (global.gc) global.gc(); const m0 = process.memoryUsage().heapUsed; run(); if (k >= 20) per = Math.min(per, (process.memoryUsage().heapUsed - m0) / 3000); }
        check("F1 " + kind + ": dt 0 changes nothing, a steady frame allocates nothing to speak of", same && per < 40, { same, bytesPerFrame: Math.round(per), phase: A.phase });
    }
}

console.log(fails ? "FAILED " + fails : "ALL PASS");
process.exit(fails ? 1 : 0);
