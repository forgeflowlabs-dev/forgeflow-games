// THE SEVEN ARTS: each of the fourteen options must change what HAPPENS, not
// only a number on a card. Real controller, spells, hits, registry, modifiers.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_arts_node.mjs
import { build, step, setLevel, input, bus, TIER, DT, ART_FX, ART_SLOTS, Progression } from "./sim_world.mjs";

let pass = 0; const bad = [];
const check = (n, ok, d) => { if (ok) pass++; else bad.push(n); console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d ?? "")); };
const near = (a, b, t) => Math.abs(a - b) <= t;

/** A level-30 world with nothing alive; `pick` = {slot: 0|1}. */
function world(pick = {}) {
    const w = build(); w.noPacks = true; w.bosses.questGate = () => false;
    setLevel(w, 30); w.progression.graceUntil = 1e9;
    for (const k in pick) if (!w.arts.choose(k, pick[k])) throw new Error("cannot pick " + k);
    const c = w.character.position; c.set(60, 0, 60); c.y = w.terrain.heightAt(60, 60);
    w.tags = {}; w.breaks = 0;
    w.each = () => { const r = w.registry; for (let e = 0; e < r.eventCount; e++) {
        if (r.evType[e] === 0) w.tags[r.evTag[e]] = (w.tags[r.evTag[e]] || 0) + r.evAmount[e];
        if (r.evType[e] === 2) w.breaks++; } };
    face(w, 0); return w;
}
/** Yaw 0 looks along -z. */
function face(w, yaw) { const r = w.rig, c = w.character.position; r.yaw = yaw;
    r.forward.set(Math.sin(yaw), -0.12, -Math.cos(yaw)).normalize();
    r.camera.position.set(c.x - Math.sin(yaw) * 5, c.y + 2.6, c.z + Math.cos(yaw) * 5); }
/** Put the crosshair on a body, `h` of the way up it. */
function aimAtBody(w, id, h = .55) { const g = w.registry, s = g.slot(id), e = w.rig.camera.position; w.rig.forward.set(g.x[s] - e.x, g.y[s] + g.height[s] * h - e.y, g.z[s] - e.z).normalize(); }
/** Hold the lock on a body, as the lock key does. */
function lockOnto(w, id) { w.targeting.targetId = id; w.lockOn.active = true; }
/** A still body, `d` metres ahead (yaw 0) and `side` to the right. */
function body(w, d, side = 0, tier = TIER.MEDIUM, poise = 1e6) { const c = w.character.position, x = c.x + side, z = c.z - d;
    return w.registry.register({ x, y: w.terrain.heightAt(x, z), z, radius: .45, height: 1.8, tier, level: 30, hp: 1e6, poiseMax: poise, name: "Post", kind: tier === TIER.BOSS ? "boss" : "enemy" }); }
const lost = (w, id) => { const s = w.registry.slot(id); return 1e6 - w.registry.hp[s]; };
function run(w, s, f) { const n = Math.round(s / DT); for (let i = 0; i < n; i++) { input.surf = false; input.moveX = input.moveZ = 0; input.boltHeld = false; w.character.health = w.character.healthMax; if (f) f(i * DT, i); step(w); } }
/** Ride along -z at speed; a hand on the board from the first frame. */
const ride = (w) => { input.surf = true; input.moveZ = 1; face(w, 0); };
const upToSpeed = (w) => { run(w, 2.5, () => ride(w)); };
const near01 = (w) => w.character.speed.toFixed(1);

// ------------------------------------------------- offers, swaps, the save (first: every world shares the one bus)
{
    const w = build(); const got = []; bus.on("art:offer", (p) => got.push(p.slot)); const P = w.progression;
    const add = (L) => { while (P.level < L) P.addXP(P.xpNeed, "t"); };
    add(8); const early = got.length; add(9); const first = got.slice();
    check("offers: nothing before level 9, the Bolt at 9", early === 0 && first.join() === "bolt" && ART_SLOTS.map((s) => s.level).join() === "9,12,15,18,20,25,30", { early, first });
    check("a locked slot cannot be taken; a taken one cannot be taken twice", !w.arts.choose("wave", 0) && w.arts.choose("bolt", 0) && !w.arts.choose("bolt", 1) && w.arts.carving, w.arts.picks);
    check("swap: refused away from a shrine, free at one, and it takes hold at once", !w.arts.swap("bolt", 1, {}).ok && w.arts.carving && w.arts.swap("bolt", 1, { atShrine: true }).ok && w.arts.shard && !w.arts.carving, w.arts.picks);
    add(12); w.arts.choose("wave", 1); P.save(); const blob = JSON.parse(localStorage.getItem("driftwake_save"));
    w.arts.picks = {}; w.arts._apply(); P.load(); check("save: picks come back from section \"arts\"", blob.arts.picks.bolt === 1 && w.arts.shard && w.arts.riptide, { saved: blob.arts, back: w.arts.picks });
    // An old save: level 21, no "arts" section at all.
    blob.level = 21; delete blob.arts; localStorage.setItem("driftwake_save", JSON.stringify(blob)); got.length = 0; P.load();
    const owed = w.arts.pendingKeys(), one = got.slice(); const order = []; for (let i = 0; i < 9 && w.arts.pendingKeys().length; i++) { const k = got[got.length - 1]; order.push(k); w.arts.choose(k, 0); }
    check("an old save past level 20 is owed five picks, offered one at a time", owed.length === 5 && one.length === 1 && order.join() === "bolt,wave,spikes,flow,bloom" && w.arts.pendingKeys().length === 0, { owed, firstOffer: one, order });
    P.newGame(); check("a new run starts with no Arts", Object.keys(w.arts.picks).length === 0 && !w.arts.updraft, w.arts.picks);
}
// ------------------------------------------------------------- 9 the Bolt
{   // Ride past at 12+ m/s, one bolt at a body ahead.
    const shot = (pick) => { const w = world(pick); upToSpeed(w); const id = body(w, 17); lockOnto(w, id); const sp = w.character.speed;
        let maxChill = 0; run(w, 1.1, (t) => { ride(w); aimAtBody(w, id); input.boltHeld = t < 0.05; maxChill = Math.max(maxChill, w.registry.chill[w.registry.slot(id)]); });
        return { dmg: +(lost(w, id) / w.spellHits.damageMult).toFixed(2), chill: maxChill, speed: +sp.toFixed(1) }; };
    const a = shot({}), b = shot({ bolt: 0 });
    check("bolt A Carving Bolt: at speed the bolt hits harder and chills; without it, neither", a.speed > 12 && a.chill === 0 && b.chill >= 1 && b.dmg > a.dmg * 1.15, { without: a, with: b });
    const volley = (pick) => { const w = world(pick); const id = body(w, 12); let fired = 0; const f = w.spells.bolt.fire.bind(w.spells.bolt); w.spells.bolt.fire = (...q) => { if (!q[8]) fired++; return f(...q); };
        run(w, 5, () => { face(w, 0); aimAtBody(w, id); input.boltHeld = true; }); return { fired, dmg: +(lost(w, id) / w.spellHits.damageMult).toFixed(1) }; };
    const c = volley({}), d = volley({ bolt: 1 });
    check("bolt B Third Shard: every fourth throw brings two more bolts, about a quarter more damage", d.fired === c.fired + 2 * Math.floor(c.fired / 4) && d.dmg > c.dmg * 1.1, { without: c, with: d });
}
// ------------------------------------------------------------- 12 the Wave
{
    const wave = (pick, surf) => { const w = world(pick); if (surf) upToSpeed(w); w.character.mana = 100; const m0 = 100; let cost = 0, reach = 0;
        run(w, 3.2, (t, i) => { if (surf) ride(w); else face(w, 0); if (i === 0) { w.spells.aim.copy(w.rig.forward); w.spells.cast(1); cost = m0 - w.character.mana; } reach = Math.max(reach, w.spells.sweep.active ? w.spells.sweep.reach : 0); });
        return { cost: +cost.toFixed(1), reach: +reach.toFixed(1) }; };
    const a = wave({}, true), b = wave({ wave: 0 }, true), foot = wave({ wave: 0 }, false);
    check("wave A Wakebreaker: cast on the board costs 8 and runs far further; on foot it is the plain Wave", a.cost === 15 && b.cost === 8 && b.reach > a.reach * 1.4 && foot.cost === 15 && near(foot.reach, a.reach, .5), { without: a, with: b, onFoot: foot });
    const pull = (pick) => { const w = world(pick); const id = body(w, 6); let kb = 0, chill = 0;
        run(w, 2.6, (t, i) => { face(w, 0); if (i === 0) { w.spells.aim.copy(w.rig.forward); w.spells.cast(1); } const s = w.registry.slot(id); kb = Math.abs(w.registry.kbZ[s]) > Math.abs(kb) ? w.registry.kbZ[s] : kb; chill = Math.max(chill, w.registry.chill[s]); });
        return { kbZ: +kb.toFixed(2), chill }; };
    const c = pull({}), d = pull({ wave: 1 });
    check("wave B Riptide: the body is thrown TOWARD the caster and chilled twice (plain Wave: away, no chill)", c.kbZ < 0 && c.chill === 0 && d.kbZ > 0 && d.chill === 2, { without: c, with: d });
}
// ----------------------------------------------------------- 15 the Spikes
{
    const through = (pick) => { const w = world(pick); upToSpeed(w); const id = body(w, 34, 1.5); const s0 = w.registry.slot(id);
        w.spells.crystallize.stand = 0; const x = w.registry.x[s0], z = w.registry.z[s0];
        w.spells._schedule(4, x - 1.2, w.terrain.heightAt(x, z), z); w.spells._pending.t = 0;
        let left = -1; run(w, 4, () => { ride(w); }); left = w.spells.crystals.alive.reduce((a, v) => a + v, 0);
        return { dmg: +(lost(w, id) / w.spellHits.damageMult).toFixed(1), crystalsLeft: left, quartersLeft: w.spells.crystallize.armed }; };
    const a = through({}), b = through({ spikes: 0 });
    check("spikes A Shatterline: riding through the standing ice breaks it (prisms gone) and hurts again; plain ice just stands", b.dmg > a.dmg + 20 && b.crystalsLeft < a.crystalsLeft && b.quartersLeft !== 15, { without: a, with: b });
    const brk = (pick) => { const w = world(pick); const id = body(w, 8, 0, TIER.MEDIUM, 85); const s = w.registry.slot(id);
        w.character.mana = 100; let cd = 0; run(w, 2.2, (t, i) => { face(w, 0); if (i === 0) { w.spells.cast(4); w.spells._pending.a0 = w.registry.x[s]; w.spells._pending.a2 = w.registry.z[s]; w.spells._pending.a1 = w.registry.y[s]; } }); cd = w.spells.cooldownLeft(4);
        return { broke: w.breaks, cooldownLeft: +cd.toFixed(1) }; };
    const c = brk({}), d = brk({ spikes: 1 });
    check("spikes B Anchor: 90 poise breaks a stance 60 cannot, and the break hands back cooldown", c.broke === 0 && d.broke === 1 && near(c.cooldownLeft - d.cooldownLeft, ART_FX.anchorRefund, .1), { without: c, with: d });
}
// ------------------------------------------------------------- 18 the Flow
{
    const cool = (pick, surf) => { const w = world(pick); if (surf) upToSpeed(w); w.spells._cdUntil[5] = w.spells._time + 14; run(w, 4, () => { if (surf) ride(w); }); return +w.spells.cooldownLeft(5).toFixed(2); };
    const a = cool({}, true), b = cool({ flow: 0 }, true), c = cool({ flow: 0 }, false);
    check("flow A Long Carve: fast on the board the cooldown runs half again as fast; standing, it does not", near(a, 10, .05) && near(b, 14 - 4 * (1 + ART_FX.throttleRate), .1) && near(c, 10, .05), { without: a, riding: b, standing: c });
    const st = world({ flow: 1 }); run(st, .5); const early = st.mods.stillMul; run(st, .8); const on = st.mods.stillMul;
    run(st, 1, () => { input.moveZ = 1; input.sprint = true; }); const linger = st.mods.stillMul; run(st, 2, () => { input.moveZ = 1; input.sprint = true; }); const off = st.mods.stillMul;
    const id = body(st, 10); const h = st.mods.hitMult(st.registry, st.registry.slot(id), 0); run(st, 3); const h2 = st.mods.hitMult(st.registry, st.registry.slot(id), 0);
    check("flow B Stillwater: +12% after a second still, held 2 s into a move, then gone", early === 1 && on === 1.12 && linger === 1.12 && off === 1 && near(h2 / h, 1.12, 1e-6), { early, on, linger, off, hitRatio: +(h2 / h).toFixed(3) });
}
// ------------------------------------------------------------ 20 the Bloom
/** A crest may throw a free rider; these ask about the Art alone. */
const flat = (w) => Object.defineProperty(w.character, "planted", { get: () => true, set() {} });
{
    const leap = (pick, surf) => { const w = world(pick); flat(w);
        if (surf) upToSpeed(w); w.character.mana = 100; let up = 0, id = -1, land = 0;
        run(w, 4, (t, i) => { if (surf) ride(w); if (i === 0) w.spells.cast(3); up = Math.max(up, w.character.airHeight); if (w.arts._rising && id < 0) id = 1; });
        return { height: +up.toFixed(2), landings: w.arts._rising ? -1 : w.arts.counters.launches }; };
    const a = leap({}, true), b = leap({ bloom: 0 }, true), c = leap({ bloom: 0 }, false);
    const w = world({ bloom: 0 }); flat(w); upToSpeed(w); w.character.mana = 100; let post = -1, was = false;
    run(w, 4, (t, i) => { ride(w); if (i === 0) w.spells.cast(3); if (w.character.airborne) was = true; if (was && post < 0 && w.character.vertVel < 0 && w.character.airHeight < 0.9) post = body(w, 3); });
    check("bloom A Updraft: cast on the board it throws the rider up and the landing bursts; on foot, or without it, nobody leaves the ground", a.height === 0 && c.height === 0 && b.height > 2 && post >= 0 && w.arts.counters.landHits === 1 && lost(w, post) > 0, { without: a, with: b, onFoot: c, landHits: w.arts.counters.landHits });
    const spread = (pick) => { const w = world(pick); const ids = []; for (let k = 0; k < 6; k++) { const q = k * Math.PI / 3; ids.push(body(w, 9 + Math.cos(q) * 3.1, Math.sin(q) * 3.1)); } const mid = body(w, 9); const s = w.registry.slot(mid);
        w.spells._schedule(3, w.registry.x[s], w.registry.y[s], w.registry.z[s]); w.spells._pending.t = 0; let live = 0; run(w, 3, () => { live = Math.max(live, w.spells.blooms.filter((q) => q.active).length); });
        return { blooms: live, ringHit: ids.filter((q) => lost(w, q) > 0).length, middle: +(lost(w, mid) / w.spellHits.damageMult).toFixed(1) }; };
    const d = spread({}), e = spread({ bloom: 1 });
    check("bloom B Cluster: three blooms stand at once and reach bodies the single one cannot", d.blooms === 1 && e.blooms === 3 && e.ringHit > d.ringHit, { without: d, with: e });
}
// ----------------------------------------------------------- 25 the Vortex
{
    const pass1 = (pick, surf) => { const w = world(pick); if (surf) upToSpeed(w); const ids = []; if (surf) for (let k = 0; k < 6; k++) ids.push(body(w, 14 + k * 12, 1));
        w.spells._schedule(5, 0, 0, 0); w.spells._pending.t = 0; let live = 0, ring = 0; run(w, 11, () => { if (surf) ride(w); if (w.spells.vortex.active) { live += DT; ring = Math.max(ring, w.spells.vortex.ring); } });
        return { seconds: +live.toFixed(1), ring: +ring.toFixed(2), struck: ids.filter((q) => lost(w, q) > 0).length, dmg: +(ids.reduce((s, q) => s + lost(w, q), 0) / w.spellHits.damageMult).toFixed(0) }; };
    const a = pass1({}, true), b = pass1({ vortex: 0 }, true), c = pass1({ vortex: 0 }, false);
    check("vortex A Eye of the Storm: a quarter tighter, lasts far longer on the board, and strikes what it is ridden into", near(b.ring, a.ring * .75, .05) && b.seconds > a.seconds + 3 && near(c.seconds, a.seconds, .2) && b.dmg > a.dmg * 2, { without: a, with: b, onFoot: c });
    const far = (pick) => { const w = world(pick); const id = body(w, 12), away = body(w, 24); w.character.mana = 100; let mx = 0;
        run(w, 6, (t, i) => { face(w, 0); if (i === 0) lockOnto(w, id); else if (i === 2) { w.targeting.targetId = -1; w.lockOn.active = false; } if (i === 0) { w.spells.aim.copy(w.rig.forward); w.spells.cast(5); } if (t > 1.5) { input.moveX = 1; } if (w.spells.vortex.active) mx = Math.max(mx, Math.hypot(w.spells.vortex.x - w.character.position.x, w.spells.vortex.z - w.character.position.z)); });
        return { hit: +(lost(w, id) / w.spellHits.damageMult).toFixed(0), farBody: lost(w, away), gap: +mx.toFixed(1), at: [w.spells.vortex._pinX, w.spells.vortex._pinZ].map((v) => +(v || 0).toFixed(1)) }; };
    const d = far({}), e = far({ vortex: 1 });
    check("vortex B Maelstrom: the storm stands where it was aimed (14 m at most) while the caster walks off; the plain one never leaves him", d.gap === 0 && d.hit === 0 && e.gap > 8 && e.hit > 0 && e.farBody === 0, { without: d, with: e });
}
// --------------------------------------------------------- 30 the Capstone
{
    const trail = (pick) => { const w = world(pick); upToSpeed(w); const id = body(w, 12, 1.2); run(w, 3.5, () => ride(w)); return { wake: +((w.tags.wake || 0) / w.spellHits.damageMult).toFixed(1), total: +(lost(w, id) / w.spellHits.damageMult).toFixed(1) }; };
    const a = trail({}), b = trail({ capstone: 0 });
    check("capstone A Frozen Wake: the line just ridden cuts what stands in it for about 2 s", a.total === 0 && b.wake > ART_FX.wakeDps * 1.2 && b.wake < ART_FX.wakeDps * 3, { without: a, with: b });
    const br = (pick) => { const w = world(pick); const id = body(w, 10); run(w, .1); const s = w.registry.slot(id); const plain = w.registry.damage(id, 100 * w.mods.hitMult(w.registry, s, 0), null); w.registry.brittleUntil[s] = w.registry.time + 5; return w.registry.damage(id, 100 * w.mods.hitMult(w.registry, s, 0), null) / plain; };
    const c = br({}), d = br({ capstone: 1 });
    check("capstone B Breaking Point: a brittle body takes 35% more, not 20%", near(c, 1.2, 1e-6) && near(d, 1.35, 1e-6), { without: +c.toFixed(3), with: +d.toFixed(3) });
}
// ------------------------------------------------------------ dt 0, memory
{
    const all = {}; for (const s of ART_SLOTS) all[s.key] = 0; const w = world(all); upToSpeed(w); const a = w.arts;
    w.spells._cdUntil[5] = w.spells._time + 9; const snap = () => JSON.stringify([w.spells._cdUntil, a._wn, a._wakeOwed, w.mods.stillMul, w.character.mana, a._stillUntil]); const s0 = snap(); a.update(0); w.mods.update(0); w.spellHits.update(0);
    check("dt 0 changes nothing", snap() === s0, "");
    if (typeof globalThis.gc !== "function") check("allocation (run node with --expose-gc)", false, "gc not exposed");
    else { body(w, 30, 1); for (let i = 0; i < 3000; i++) a.update(DT); gc(); const h0 = process.memoryUsage().heapUsed; for (let i = 0; i < 20000; i++) a.update(DT); gc(); const kb = (process.memoryUsage().heapUsed - h0) / 1024;
        check("allocation: 20,000 Arts updates keep nothing", kb < 64, { keptKB: +kb.toFixed(1) }); }
}
console.log("\n" + pass + " / " + (pass + bad.length) + " Arts checks PASS"); for (const b of bad) console.log("FAILED: " + b);
process.exit(bad.length ? 1 : 0);
