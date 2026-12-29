/**
 * M9 FIGHT: difficulty, foe pressure, champions, the weight of a blow, fighting
 * from the board, and light that keeps its brightness from land to land.
 * Run: node --import ./node_three_register.mjs qa_m9fight_node.mjs
 */
import { readFileSync } from "node:fs";
import { build, step, setSeed, setLevel, input, enemyList, DT } from "./sim_world.mjs";
let pass = 0; const bad = [];
const check = (n, ok, d) => { if (ok) pass++; else bad.push(n); console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d ?? "")); };
const group = async (n, f) => { try { await f(); } catch (e) { check(n, false, String(e && e.message).slice(0, 160)); } };
const src = (p) => readFileSync(new URL("../src/" + p, import.meta.url), "utf8");
const world = (realm = "cold", L = 8) => { setSeed(5); const w = build(); w.noPacks = true; w.bosses.questGate = () => false; if (realm !== "cold") w.enterRealm(realm); setLevel(w, L);
  w.character.position.set(60, w.terrain.heightAt(60, 60), 60); for (const s of w.encounters._slots) s.nextAt = 1e9;
  w.bot = () => { input.moveX = input.moveZ = 0; input.moving = input.surf = false; w.character.health = w.character.healthMax; }; step(w); return w; };
const put = (w, key, dz = 6, L = 8) => { const p = w.character.position, id = w.enemies.spawn(key, p.x, p.z - dz, L); let i = 0; while (!(w.enemies.alive[i] && w.enemies.id[i] === id)) i++; return { id, i, s: w.registry.slot(id) }; };
const paper = (w) => { const f = () => new Float32Array(24); return w.enemies.vis = { realm: "cold", leanX: f(), leanZ: f(), drop: f(), hitGlow: f(), spawn() {}, free() {}, drive() {}, driveBolt() {}, update() {} }; };

// ------------------------------------------------------------- the choice
await group("difficulty", async () => {
  const mem = {}; globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }, clear: () => { for (const k in mem) delete mem[k]; } };
  const D = await import("../src/core/difficulty.js"), c = D.challenge;
  check("a player who never chose plays the tuned middle", D.loadDifficulty() === "rider" && c.hurt === 1 && c.rest === 1 && c.warn === 1 && c.turns === 0 && Object.keys(mem).length === 0);
  mem.driftwake_difficulty = "nonsense"; const odd = D.loadDifficulty(); D.setDifficulty("constructor"); const odd2 = c.name; D.setDifficulty(undefined);
  check("a broken or unknown choice is the middle, never a crash", odd === "rider" && odd2 === "rider" && c.name === "rider");
  D.setDifficulty("stormborn"); check("the choice is kept under its own key", Object.keys(mem).join() === "driftwake_difficulty" && mem.driftwake_difficulty === "stormborn" && D.loadDifficulty() === "stormborn", mem);
  const lost = {}, w = world("cold", 8);
  for (const n of D.NAMES) { D.setDifficulty(n); w.character.health = w.character.healthMax; w.enemies._pIFrameUntil = 0; w.progression.graceUntil = 0; const h = w.character.health; w.enemies._hurtPlayer(20, 60, 50); lost[n] = +(h - w.character.health).toFixed(2); w.enemies._pIFrameUntil = 0; }
  check("one blow costs less in Story and more as Stormborn", lost.story > 0 && lost.story < lost.rider && lost.rider < lost.stormborn, lost);
  const hp = D.NAMES.map((n) => { D.setDifficulty(n); return w.registry.hpMax[put(w, "rimeImp").s]; });
  check("no choice thickens anybody's health", hp[0] === hp[1] && hp[1] === hp[2], hp);
  D.setDifficulty("rider"); });
await group("pressure", () => { const w = world(), e = w.enemies, r = [2, 10, 20].map((L) => { e._pressure(L); return [e._rest, e._meleeMax, e._rangedMax]; });
  check("foes strike sooner as the lands go by, from no gentler than the old middle game; two in reach of a lone pair [M10: the owner found the long rests trivial]", r[0][0] <= 1 && r[0][0] > .8 && r[1][0] < r[0][0] && r[2][0] < 0.7 && r.every((x) => x[1] === 2) && r[2][2] === 3, r); });
// -------------------------------------------------------------- champions
await group("champion", () => { const w = world(), e = w.enemies, R = w.registry, c = put(w, "glacierBrute", 14); e.champion(c.id, "rimeImp", 3);
  const g = () => enemyList(w).filter((i) => i !== c.i && R.hp[R.slot(e.id[i])] > 0), hit = (n) => { const h = R.hp[c.s]; R.damage(c.id, n, { tag: "wave" }); return h - R.hp[c.s]; };
  const n0 = g().length, a = hit(20); for (const i of g()) R.damage(e.id[i], 1e6, { tag: "wave" }); step(w); hit(1); const b = hit(20);
  check("a champion takes little harm until its guards are down, then more than usual", n0 === 3 && b > 4 * a, { guards: n0, guarded: +a.toFixed(1), bare: +b.toFixed(1) });
  hit(R.hp[c.s] * 0.9); const half = R.hp[c.s] / R.hpMax[c.s]; step(w); step(w); const n1 = g().length; for (const i of g()) R.damage(e.id[i], 1e6, { tag: "wave" }); step(w); hit(R.hpMax[c.s] * 0.3); step(w); step(w);
  check("at half health it calls once more, and only once", Math.abs(half - 0.5) < 1e-3 && n1 === 3 && g().length === 0, { half, second: n1, third: g().length }); });
await group("guards leave", () => { const w = world(), e = w.enemies, live = () => enemyList(w).length, a = put(w, "glacierBrute", 14); e.champion(a.id, "rimeImp", 3); const n = live(); e.despawn(a.id); const m = live();
  const b = put(w, "glacierBrute", 14); e.champion(b.id, "rimeImp", 3); w.registry.damage(b.id, 1e6, { tag: "wave" }); for (let k = 0; k < 120; k++) step(w); const g = live(); w.character.position.x += 200; step(w); step(w);
  check("a champion's guards never stay behind in the world", n === 4 && m === 0 && g >= 3 && live() === 0, { n, m, g, left: live() }); });
// ---------------------------------------------------------------- Wardens
await group("wardens", async () => { const S = await import("../src/combat/bosses/scripts.js"), all = Object.values(S).filter((v) => v && typeof v === "object").flatMap((v) => (v.phases ? [v] : Object.values(v).flatMap((x) => (x && x.phases ? [x] : x && typeof x === "object" ? Object.values(x).filter((y) => y && y.phases) : []))));
  const u = [...new Set(all)]; check("every Warden has three parts to his fight", u.length === 6 && u.every((d) => d.phases.length === 2 && d.phases[0] > d.phases[1]), u.map((d) => d.phases)); });
// ----------------------------------------------------------------- weight
await group("weight", () => { const lean = {}; let away = true, back = true, side = 1;
  for (const [k, key] of [["small", "rimeImp"], ["large", "glacierBrute"]]) for (const tag of ["bolt", "wave"]) { const w = world(), v = paper(w), f = put(w, key); w.registry.poiseMax[f.s] = 0; w.registry.damage(f.id, 0.5, { tag }); let m = 0; step(w);
    for (let n = 0; n < 90; n++) { m = Math.max(m, -v.leanZ[f.i]); if (n === 2) { if (v.leanZ[f.i] >= 0) away = false; side = Math.min(side, Math.abs(v.leanX[f.i] / v.leanZ[f.i])); } step(w); } lean[k + " " + tag] = +m.toFixed(3); if (Math.hypot(v.leanX[f.i], v.leanZ[f.i]) > 0.01) back = false; }
  check("a blow throws the body away from the rider, and it stands up again", away && back && side > 0.5, { side: +side.toFixed(2) });
  check("a Wave moves a body more than a bolt, a small one more than a large", lean["small wave"] > lean["small bolt"] && lean["large wave"] > lean["large bolt"] && lean["small wave"] > 1.8 * lean["large wave"] && lean["large bolt"] > 0.03, lean);
  const w = world(), v = paper(w), f = put(w, "glacierBrute"); w.registry.damage(f.id, 1, { tag: "spikes", poise: 1e5 }); step(w); const bits = w.enemies.weight.stats.bits; for (let n = 0; n < 30; n++) step(w); const low = v.drop[f.i], T = w.registry.breakUntil[f.s] - w.registry.time; for (let n = 0; n < 180; n++) step(w);
  check("a broken stance sheds armour, hangs open, and is up again when the window shuts", bits >= 3 && low < -0.05 && T > 1 && Math.abs(v.drop[f.i]) < 0.02, { bits, low: +low.toFixed(3), left: +T.toFixed(2), after: +v.drop[f.i].toFixed(3) });
  const t = w.enemies.weight.t[f.i]; w.enemies.weight.update(0); check("no time, no movement", w.enemies.weight.t[f.i] === t); });
// -------------------------------------------------------------- the board
await group("riding", async () => { const { RidingStyle, RIDE } = await import("../src/combat/ridingStyle.js");
  const w = world(), R = w.registry, e = w.enemies, c = w.character, r = new RidingStyle(e, R, c, w.spellHits), f = [put(w, "rimeImp", 40), put(w, "rimeImp", 60)];
  const ride = (id, off, v = 12) => { const s = R.slot(id), k = e.id.indexOf(id); c.surf = 1; c.velocity.set(0, 0, -v); for (let z = 8; z > -8; z -= v / 60) { c.position.set(e.x[k] + off, e.y[k], e.z[k] + z); R.time += 1 / 60; r.update(1 / 60); } return s; };
  ride(f[0].id, 2.6); const one = r.chain, m1 = r.mult; ride(f[1].id, 2.6); const two = r.chain; ride(f[1].id, 2.6); const same = r.chain;
  check("each different foe passed close adds to the run; the same one again does not", one === 1 && two === 2 && same === 2 && m1 > 1, { one, two, same, m1 });
  const v0 = Math.hypot(c.velocity.x, c.velocity.z); check("the run never adds speed", v0 <= 12 + 1e-6, v0);
  e.playerHurtPulse++; r.update(1 / 60); check("being hit ends the run", r.chain === 0 && r.mult === 1);
  ride(f[0].id, 5); const far = r.chain; ride(f[0].id, 2.6, 6); check("too far or too slow is not a pass", far === 0 && r.chain === 0);
  const h = R.hp[f[0].s]; ride(f[0].id, 0.3); check("riding through a small foe cuts it, once", r.stats.cuts === 1 && R.hp[f[0].s] < h && Math.hypot(c.velocity.x, c.velocity.z) === 12, r.stats);
  const g = put(w, "glacierBrute", 90); ride(g.id, 0.3); check("a big one costs the rider speed", Math.hypot(c.velocity.x, c.velocity.z) < 12 * RIDE.drag + 0.01);
  const ch = r.chain; r.update(0); check("time stopped: nothing changes", r.chain === ch); });
// ------------------------------------------------------- light and numbers
await group("light", async () => { const { S } = await import("../src/core/settings.js"); const three = await import("three"); const g = {}, ex = S.exposure;
  const { ImpactBursts } = await import("../src/vfx/burst.js"), { ShockwaveRings } = await import("../src/vfx/shockwave.js"); const b = new ImpactBursts(new three.Scene(), {}), s = new ShockwaveRings(new three.Scene(), {});
  for (const [n, x] of [["cold", 0.105], ["sand", 0.17], ["ash", 0.95]]) { S.exposure = x; b.update(0.01); s.update(0.01, null, null); g[n] = [b.material.uniforms.uFxGain.value * x, s.material.uniforms.uFxGain.value * x].map((v) => +v.toFixed(4)); } S.exposure = ex;
  check("burst and shockwave light is equally bright on screen in every land", Object.values(g).every((v) => v.every((k) => Math.abs(k - 0.105) < 1e-3)), g); });
check("a staged scene starts on a clean field", /scene:begin"[^\n]*spells\.settle\(\)[^\n]*hazards\.clear\(\)[^\n]*hazardFx\.clear\(\)/.test(src("main.js")));
await group("settle", () => { const w = world(), n = {}; for (const cut of [false, true]) { w.character.mana = 999; w.spells.cast(4); step(w); if (cut) w.spells.settle(); let m = 0; for (let k = 0; k < 90; k++) { step(w); m = Math.max(m, w.spells.activeCount); } n[cut ? "cut" : "left"] = m; w.spells.settle(); for (let k = 0; k < 600; k++) step(w); }
  check("a cast still in the hands when a scene starts does not go off in it", n.left > 0 && n.cut === 0, n); });
check("only the spell's crystals take the land's stone; shrines and gate stay ice", /SPELL_STONE: 1/.test(src("spells/crystals.js")) && !/SPELL_STONE/.test(src("world/shrine.js") + src("world/portal.js")));
await group("hitstop", async () => { const { HitStop } = await import("../src/core/hitstop.js"); const run = (type, tier, tag, share) => { const R = { eventCount: 1, evKind: ["enemy"], evType: [type], evTier: [tier], evTag: [tag], evShare: [share], isHeavy: () => type === 0 && share > 0.12 }; const h = new HitStop(R, null, null); h.update(1e-4); const s = h._dur; return [+s.toFixed(3), h._minScale]; };
  const k = run(1, 0, "bolt", 1), hv = run(0, 4, "wave", 0.2), brk = run(2, 4, "poisebreak", 0);
  check("the owner's kill and heavy stops are unchanged; a big stance break has its own", k[0] === 0.06 && k[1] === 0.05 && hv[0] === 0.04 && hv[1] === 0.25 && brk[0] === 0.08 && brk[1] < 0.1, { k, hv, brk }); });
await group("numbers", async () => { const { Floaters } = await import("../src/ui/floaters.js"); const F = Object.create(Floaters.prototype), out = []; const R = { time: 0, eventCount: 0, evType: [], evId: [], evAmount: [], evTag: [], evX: [], evY: [], evZ: [], evTier: [], evShare: [], breakUntil: [0], brittleUntil: [0], slot: () => 0, isHeavy: () => false };
  const { input: I } = await import("../src/core/input.js"); const L0 = Object.getOwnPropertyDescriptor(I, "locked"); I.locked = true; Object.assign(F, { registry: R, rig: null, overlay: null, _show: true, el: { classList: { toggle() {} } }, _consumed: new Uint8Array(64), _word: "", _wordId: -1, _wordAt: 0, _tId: new Int32Array(8).fill(-1), _tSum: new Float32Array(8), _tAt: new Float32Array(8), _tX: new Float32Array(8), _tY: new Float32Array(8), _tZ: new Float32Array(8), _spawn: (x, y, z, t, c) => out.push([t, c]) });
  const one = (type, amt, tag) => { R.eventCount = 1; R.evType[0] = type; R.evId[0] = 7; R.evAmount[0] = amt; R.evTag[0] = tag; R.evX[0] = R.evY[0] = R.evZ[0] = 0; F.update(); R.eventCount = 0; };
  for (let n = 0; n < 30; n++) { R.time += 1 / 60; one(0, 0.5, "vortex"); } R.time += 1; F.update(); const ticks = out.length, sum = out.reduce((a, b) => a + +b[0], 0); out.length = 0;
  for (let n = 0; n < 60; n++) { R.time += 1 / 60; one(3, 0, "immune"); } const said = out.length; out.length = 0;
  check("a Vortex on a Warden says IMMUNE once, not in a stream", said === 1, said);
  one(0, 9, "bolt"); one(0, 40, "wave"); R.breakUntil[0] = 99; one(0, 60, "wave"); if (L0) Object.defineProperty(I, "locked", L0);
  check("a stream of ticks is a couple of numbers with the same total", ticks > 0 && ticks <= 2 && Math.abs(sum - 15) <= 1, { ticks, sum });
  check("a bolt, a spell and a blow in the open moment are three sizes", /flt-m/.test(out[0][1]) && /flt-l/.test(out[1][1]) && /flt-xl/.test(out[2][1]), out); });
console.log(bad.length ? "FAILED: " + bad.join("; ") : `=== ${pass} / ${pass} m9fight checks PASS ===`);
process.exit(bad.length ? 1 : 0);
