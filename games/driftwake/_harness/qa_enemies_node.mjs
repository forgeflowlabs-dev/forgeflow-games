// PACKS AND ARMOUR: every ordinary body walks the world in a pack that has a
// shape and a plan, nobody runs away for good, and each creature's armour has a
// tell and an answer among the player's spells.
//   node --expose-gc --import ./_harness/node_three_register.mjs ./_harness/qa_enemies_node.mjs
import { build, step, setSeed, setLevel, aimAt, input, enemyList, DT, CD, bus } from "./sim_world.mjs";
const { UNITS } = await import("../src/combat/enemies.js");
const { BY_REALM, bodyForKey, selfCheck } = await import("../src/combat/roster.js");
const { PACKS, JOB } = await import("../src/combat/packs.js");
let pass = 0; const bad = [];
const check = (n, ok, d) => { if (ok) pass++; else bad.push(n); console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d ?? "")); };
const LV = { cold: 8, sand: 14, ash: 25 }, REALMS = ["cold", "sand", "ash"], CAP = { cold: 18, sand: 20, ash: 20 }   /* [M10] was 10/12/12: "not enough monsters" */;
const slugOf = new Set(PACKS.flatMap((p) => p.units));
// ------------------------------------------------------------ the pack table
{ const miss = UNITS.filter((u) => u.tier < 5 && !["boss", "warden", "guardian"].includes(u.animRole)).filter((u) => !slugOf.has(u.key) && !slugOf.has(u.slug));
  check("every ordinary body is in some pack", miss.filter((u) => !PACKS.some((p) => p.realm === u.realm && p.units.includes(u.key))).length === 0, miss.map((u) => u.key + "/" + u.slug));
  check("at least 8 packs a realm, each within the alive cap", REALMS.every((r) => PACKS.filter((p) => p.realm === r).length >= 8) && PACKS.every((p) => p.units.length <= CAP[p.realm]), REALMS.map((r) => PACKS.filter((p) => p.realm === r).length));
  const lost = PACKS.flatMap((p) => p.units.concat(p.call || []).filter((k) => { const b = bodyForKey(k); return !b || !BY_REALM[p.realm].includes(b.slug); }).map((k) => p.name + ":" + k));
  check("every creature in a pack has a body its realm loads", lost.length === 0 && selfCheck().length === 0, { lost, self: selfCheck() });
  const plans = REALMS.map((r) => new Set(PACKS.filter((p) => p.realm === r).map((p) => p.plan)).size);
  check("at least 6 different plans in each realm", plans.every((n) => n >= 6), plans); }
const world = (realm, L = LV[realm]) => { setSeed(5); const w = build(); w.bosses.questGate = () => false; if (realm !== "cold") w.enterRealm(realm); setLevel(w, L); w.character.position.set(60, w.terrain.heightAt(60, 60), 60); return w; };
const run = (w, s, f) => { for (let k = 0; k < s / DT; k++) { step(w); f && f(); } };
const still = (w) => { w.bot = () => { input.moveX = input.moveZ = 0; input.moving = input.surf = false; w.character.health = w.character.healthMax; }; };
// ------------------------------------------------------------- the director
for (const realm of REALMS) {
  const w = world(realm); still(w); const E = w.encounters, seq = []; let cap = 0;
  const q0 = E._queuePack.bind(E); E._queuePack = (sl, P, ...a) => { seq.push(P); return q0(sl, P, ...a); };
  for (let n = 0; n < 40; n++) { run(w, 6, () => { cap = Math.max(cap, enemyList(w).filter((i) => w.enemies.state[i] !== 14).length); });
    for (const sl of E._slots) sl.nextAt = Math.min(sl.nextAt, w.t); for (const i of enemyList(w)) w.registry.damage(w.enemies.id[i], 1e6, { tag: "wave" }); run(w, 4.5); for (const i of enemyList(w)) w.registry.damage(w.enemies.id[i], 1e6, { tag: "wave" }); }
  const rep = seq.filter((p, i) => i && p === seq[i - 1]).length, kinds = new Set(seq.map((p) => p.name));
  check(realm + ": the same pack never comes twice running; the alive cap holds", seq.length > 15 && rep === 0 && kinds.size >= 7 && cap <= CAP[realm], { packs: seq.length, rep, kinds: kinds.size, cap });
}
{ const w = world("cold", 1); still(w); const names = new Set(); const E = w.encounters, q0 = E._queuePack.bind(E); E._queuePack = (sl, P, ...a) => { names.add(P.gate); return q0(sl, P, ...a); };
  for (let n = 0; n < 25; n++) { run(w, 8); for (const i of enemyList(w)) w.registry.damage(w.enemies.id[i], 1e6, { tag: "wave" }); }
  check("a level 1 player only meets starting packs", names.size === 1 && names.has(1), [...names]); }
// --------------------------------------------------------- shape, then a plan
const spawn = (w, name, at = 32) => { const E = w.encounters, p = w.character.position; const f = E._findAnchor; E._findAnchor = function () { this._ax = p.x; this._az = p.z - at; return true; }; for (const sl of E._slots) sl.nextAt = 1e9; const ok = E.spawnPack(name); E._findAnchor = f; for (const sl of E._slots) sl.nextAt = 1e9; run(w, 1.4); return ok; };
{ const late = [], loose = [];
  for (const P of PACKS) { const w = world(P.realm); still(w); if (!spawn(w, P.name, 40)) { late.push(P.name + "!"); continue; }
    const l = enemyList(w), S = w.enemies.squads; if (l.length !== P.units.length) late.push([P.name, l.length, P.units.length]);
    let off = 0; for (const i of l) { S._place(i, S.k[0]); off = Math.max(off, Math.hypot(w.enemies.x[i] - S.px, w.enemies.z[i] - S.pz)); } if (off > 5) loose.push([P.name, +off.toFixed(1)]); }
  check("a pack stands complete, in its shape, within 1.5 s", late.length === 0 && loose.length === 0, { late, loose }); }
{ const slow = []; for (const P of PACKS) { const w = world(P.realm); still(w); w.rig.yaw = 0; spawn(w, P.name, 20); run(w, 4); const e = w.enemies; if (!e.squads.k[0].hot) continue; for (const i of enemyList(w)) if (e.resting(i)) slow.push([P.name, e.units[e.unitOf[i]].key]); }
  check("once a pack is roused nobody in it stands idle, however late they stood up", slow.length === 0, slow); }
{ const away = [], idle = []; let tok = 0; const melee = (w) => { let t = 0; for (const i of enemyList(w)) t += w.enemies.token[i] === 1 ? 1 : 0; tok = Math.max(tok, t); };
  for (const P of PACKS) { const w = world(P.realm); still(w); spawn(w, P.name, 24); const e = w.enemies, S = e.squads; const l = enemyList(w); for (const i of l) { e.wake(i, .1); } S.alert(l[0]); const reg = w.registry;
    if (P.lead >= 0) { run(w, 3); const lead = S.k[0].lead; if (lead >= 0) { reg.undying[reg.slot(e.id[lead])] = 0; reg.damage(e.id[lead], 1e7, { tag: "wave" }); } }
    // Twelve seconds after losing its leader, everyone still standing is near.
    run(w, 12, () => melee(w)); const p = w.character.position; for (const i of enemyList(w)) { const u = e.units[e.unitOf[i]]; if (u.holdGround || e.state[i] === 14) continue; const d = Math.hypot(e.x[i] - p.x, e.z[i] - p.z); if (d > 30) away.push([P.name, u.key, +d.toFixed(0)]); if (e.resting(i)) idle.push([P.name, u.key]); } }
  check("nobody runs for good: 12 s after the leader falls the rest are on you", away.length === 0 && idle.length === 0, { away, idle }); check("two to five melee attackers at once, more with a bigger pack [M10: was two]", tok >= 2 && tok <= 5, tok); }
// ------------------------------------------------------------ the pack moves
{ const w = world("cold"); still(w); spawn(w, "Ski Patrol", 24); const e = w.enemies, S = e.squads; let marks = 0, warn = 1e9, seen = new Map(), max = 0, two = 0; const was = new Map(); S.alert(enemyList(w)[0]);
  run(w, 14, () => { let r = 0; for (const i of enemyList(w)) { if (S.ph[i] === 1 && was.get(i) === 0) { seen.set(i, w.t); marks++; } was.set(i, S.ph[i]); if (S.ph[i] === 2) { r++; if (seen.has(i)) { warn = Math.min(warn, w.t - seen.get(i)); seen.delete(i); } } max = Math.max(max, e.speedNow[i]); } two = Math.max(two, r); });
  check("skiers ride marked lines in turn: 0.8 s of warning, never three at once, no faster than 32 m/s", marks >= 3 && warn >= .8 && two <= 2 && max <= 32, { marks, warn: +warn.toFixed(2), two, max: +max.toFixed(1) }); }
{ const w = world("cold"); still(w); spawn(w, "Ritual Circle", 22); const e = w.enemies, S = e.squads, reg = w.registry; const r = enemyList(w).find((i) => S.job[i] === JOB.RITE); S.alert(r); run(w, 3); const on = S.k[0].rite, haz = S.k[0].haz; reg.damage(e.id[r], 1, { tag: "spikes", cc: "stun", ccDur: 1.5 }); run(w, .2); const o = enemyList(w).find((i) => i !== r);
  check("a stunned ritualist loses the rite, its circle goes, and the pack reels", on === 1 && haz >= 0 && S.k[0].rite === 2 && w.hazards.state[haz] === 0 && S.reeling(o), { on, rite: S.k[0].rite, reel: S.reeling(o) }); }
{ const w = world("cold"); still(w); spawn(w, "Standard Bearer", 22); const e = w.enemies, S = e.squads, f = S.k[0].flag, o = enemyList(w).find((i) => i !== f && !e.units[e.unitOf[i]].carapaceHp); e.x[o] = e.x[f] + 2; e.z[o] = e.z[f]; const reg = w.registry; w.registry.move(e.id[o], e.x[o], e.y[o], e.z[o]); const a = reg.damage(e.id[o], 10, { tag: "wave" }), prop = S.k[0].prop; reg.damage(e.id[f], 1e7, { tag: "wave" }); run(w, .1); S.k[0].reel = 0; const b = reg.damage(e.id[o], 10, { tag: "wave" });
  check("the banner covers its pack until its bearer falls", prop >= 0 && Math.abs(a - 7) < .1 && Math.abs(b - 10) < .1, { prop, a, b }); }
{ const w = world("sand"); still(w); spawn(w, "Watch Post", 24); const e = w.enemies, S = e.squads, lead = S.k[0].lead, n0 = enemyList(w).length; S.alert(lead); run(w, 9); const n1 = enemyList(w).length;
  const v = world("sand"); still(v); spawn(v, "Watch Post", 24); const f = v.enemies, l2 = f.squads.k[0].lead; f.squads.alert(l2); let cut = 0; run(v, 9, () => { if (!cut && f.state[l2] === 11) { cut = 1; const s = v.registry.slot(f.id[l2]); v.registry.stunUntil[s] = v.registry.time + 1; } });
  check("a lookout's call brings help once; stunned mid-call it brings none", n1 > n0 && cut === 1 && enemyList(v).length === n0, { n0, n1, cut, stopped: enemyList(v).length }); }
{ const w = world("ash"); still(w); spawn(w, "Ash Drift", 23); const e = w.enemies, S = e.squads; let least = 1e9, t0 = new Map(), up = 0; S.alert(enemyList(w)[0]); run(w, 8, () => { for (const i of enemyList(w)) { if (S.ph[i] === 1 && !t0.has(i)) t0.set(i, w.t); if (S.ph[i] === 2 && t0.has(i) && t0.get(i) > 0) { least = Math.min(least, w.t - t0.get(i)); t0.set(i, -1); up++; } } });
  check("what comes up out of the ground marks the spot 0.6 s before", up >= 3 && least >= .6, { up, least: +least.toFixed(2) }); }
// ------------------------------------------------------- armour: tell and answer
const one = (key, realm, d = 8) => { const w = world(realm); w.noPacks = true; still(w); const p = w.character.position; w.enemies.spawn(key, p.x, p.z - d, LV[realm]); const i = enemyList(w)[0]; const e = w.enemies; const face = () => { e.yaw[i] = Math.atan2(p.x - e.x[i], -(p.z - e.z[i])); }; run(w, .1); face(); return { w, i, e, reg: w.registry, id: e.id[i], face, s: w.registry.slot(e.id[i]) }; };
const words = (w) => { const o = [], r = w.registry; for (let k = 0; k < r.eventCount; k++) if (r.evType[k] === 3) o.push(r.evTag[k]); return o; };
for (const [k, r] of [["hailPlateGuard", "cold"], ["boneKnight", "sand"]]) { const a = one(k, r); const f = a.reg.damage(a.id, 10, { tag: "bolt" }), told = words(a.w).includes("blocked"); a.e.yaw[a.i] += Math.PI; const back = a.reg.damage(a.id, 10, { tag: "bolt" }); a.face(); a.reg.damage(a.id, 1, { tag: "wave" }); a.reg.staggerUntil[a.s] = 0; a.reg.stunUntil[a.s] = 0; const open = a.reg.damage(a.id, 10, { tag: "bolt" }); run(a.w, 5); a.face(); a.e.state[a.i] = 2; a.reg.staggerUntil[a.s] = a.reg.stunUntil[a.s] = 0; const again = a.reg.damage(a.id, 10, { tag: "bolt" });
  check(k + ": the shield turns a bolt from the front and says so; behind it or after a Wave it does not", f < 2 && told && back === 10 && open === 10 && again < 2, { f, told, back, open, again }); }
{ const a = one("scourScout", "sand", 10); const f = a.reg.damage(a.id, 10, { tag: "bolt" }), told = words(a.w).includes("parried"), g = a.reg.damage(a.id, 10, { tag: "bolt" }); const b = one("scourScout", "sand", 10), v = b.reg.damage(b.id, 10, { tag: "wave" });
  check("scourScout bats away one bolt, not the next, and never a Wave", f === 0 && told && g === 10 && v === 10, { f, told, g, v }); }
{ const a = one("packIceGolem", "cold"); const M = a.reg.hpMax[a.s]; run(a.w, .1); const on = a.e.guards.cores.filter((c) => c >= 0).length; const b = a.reg.damage(a.id, 10, { tag: "bolt" }), k = a.reg.damage(a.id, 10, { tag: "spikes" }); a.reg.hp[a.s] = M * .75; run(a.w, .1); const st = a.reg.staggerUntil[a.s] > a.reg.time, left = a.e.guards.cores.filter((c) => c >= 0).length;
  check("the golem wears five crystals; Spikes crack harder than bolts; each one lost staggers it", on === 5 && k > b * 2 && st && left === 4, { on, b, k, st, left }); }
for (const key of ["glacierBrute", "32_v2_cold_glacier_brute"]) { const a = one(key, "cold"); const b = a.reg.damage(a.id, 10, { tag: "bolt" }); const c0 = a.e.carapace[a.i]; let n = 0; while (a.e.carapace[a.i] > 0 && n < 40) { a.reg.damage(a.id, 20, { tag: "spikes" }); n++; }
  check(key + ": the shell takes part of the blow, Spikes crack it, and it reels", b < 7 && c0 > 0 && n < 12 && a.reg.staggerUntil[a.s] > a.reg.time, { b, c0: +c0.toFixed(0), n }); }
for (const [k, r] of [["duneBrute", "sand"], ["slagBrute", "ash"]]) { const a = one(k, r); a.reg.damage(a.id, 1, { tag: "spikes" }); const b = a.reg.damage(a.id, 10, { tag: "bolt" }); run(a.w, 3); a.e.guards.openUntil[a.i] = 0; const c = a.reg.damage(a.id, 10, { tag: "bolt" }); a.e.guards.winded(a.i); const v = a.reg.damage(a.id, 10, { tag: "bolt" }); check(k + ": Spikes open the visor (x2), a missed charge leaves it winded (x1.5)", b === 20 && c === 10 && v === 15, { b, c, v }); }
{ const a = one("scorchWarden", "ash", 6); a.e.wake(a.i, .1); run(a.w, .6); const inn = a.reg.damage(a.id, 10, { tag: "bolt" }), ring = a.e.guards.ward[a.i]; a.reg.stunUntil[a.s] = a.reg.time + 1; run(a.w, .1); const out = a.reg.damage(a.id, 10, { tag: "bolt" });
  check("inside the jailer's ring spells are weak; stunned, the ring goes out", ring >= 0 && Math.abs(inn - 6.5) < .01 && out === 10 && a.e.guards.ward[a.i] < 0, { ring, inn, out });
  const chain = (dodge) => { const b = one("scorchWarden", "ash", 11); b.e.wake(b.i, .05); let mark = 0, d0 = 0, d1 = 0; const c = b.w.character; run(b.w, 9, () => { const h = b.e.lobHaz[b.i]; if (b.e.state[b.i] === 3 && h >= 0 && b.w.hazards.kind[h] === 3) { mark = Math.max(mark, b.e.stateT[b.i]); d0 = Math.hypot(c.position.x - b.e.x[b.i], c.position.z - b.e.z[b.i]); if (dodge && b.e.stateT[b.i] < .15) c.position.x += .5; } if (b.e._pullT > 0) d1 = 1; }); return { mark: +mark.toFixed(2), d0: +d0.toFixed(1), pulled: d1 }; };
  const hit = chain(false), miss = chain(true); check("the chain is marked first, drags you in, and misses if you step off it", hit.mark >= .6 && hit.pulled === 1 && miss.mark >= .6 && miss.pulled === 0, { hit, miss }); }
{ const a = one("frostStalker", "cold", 20); a.e.dive(a.i); a.e.submerge[a.i] = 1; const b = a.reg.damage(a.id, 10, { tag: "bolt" }); a.reg.damage(a.id, 1, { tag: "wave" }); const st = a.reg.stunUntil[a.s] > a.reg.time + 1; check("under the surface bolts mostly miss; a Wave throws it out, dazed", b === 2.5 && st, { b, st }); }
// -------------------------------------------------------------- paid once
for (const [k, r] of [["glassRevenant", "cold"], ["hourglassAutomaton", "sand"]]) { const a = one(k, r); let kills = 0; const off = bus.on("enemy:killed", (p) => { if (p.id === a.id) kills++; }); a.reg.damage(a.id, 1e6, { tag: "wave" }); run(a.w, .3); const first = kills; run(a.w, 4.5); const up = a.reg.hp[a.s]; a.reg.damage(a.id, 1e6, { tag: "wave" }); run(a.w, 1); const b = one(k, r); let k2 = 0; bus.on("enemy:killed", (p) => { if (p.id === b.id) k2++; }); kills = Math.min(kills, 9); const was = kills; b.reg.damage(b.id, 1e6, { tag: "wave" }); run(b.w, .3); b.reg.damage(b.id, 1e6, { tag: "bolt" }); run(b.w, 5);
  check(k + ": gets up once and pays once, whether it rebuilt or its heap was broken", first === 0 && up > 1 && was === 1 && k2 === 1, { first, up: +up.toFixed(0), was, k2 }); }
// ---------------------------------------------------------- frozen, and steady
{ const w = world("cold"); still(w); spawn(w, "Ski Patrol", 24); w.enemies.squads.alert(enemyList(w)[0]); run(w, 4); const e = w.enemies; const snap = () => JSON.stringify([[...e.x], [...e.z], [...e.state], [...e.stateT], [...e.squads.pt], [...e.squads.ph], e.squads.time, [...w.hazards.t]]); const a = snap(); for (let k = 0; k < 30; k++) e.update(0); check("a frozen frame changes nothing", a === snap()); }
if (globalThis.gc) { const w = world("ash"); still(w); spawn(w, "Slag Wall", 24); w.enemies.squads.alert(enemyList(w)[0]); run(w, 6); const e = w.enemies; const beat = (n) => { for (let k = 0; k < n; k++) { e.squads.update(1e-6); e.guards.update(); for (let i = 0; i < 24; i++) if (e.alive[i]) { e.squads.cover(i); e.squads.pace(i); } } }; beat(20000); gc(); const m0 = process.memoryUsage().heapUsed; beat(3000); const m1 = process.memoryUsage().heapUsed; check("a steady frame of packs and armour allocates nothing", m1 - m0 < 3000 * 40, { bytesPerFrame: +((m1 - m0) / 3000).toFixed(1) }); }
console.log(bad.length ? "FAILED: " + bad.join(" | ") : `=== ${pass} / ${pass} enemy checks PASS ===`); process.exit(bad.length ? 1 : 0);
