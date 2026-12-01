// duel_timeline — one fight, told event by event, to see WHY a cell of the ruler fails.
//   node tools/rig/duel_timeline.mjs --persona=masher --bout=v1 --seed=3 [--root=<sim>] [--rules=duel] [--no=kick] [--cheap=inclick] [--from=0 --to=60] [--every=0.5]
//   node tools/rig/duel_timeline.mjs --ai=murmillo,thraex --seed=3 [--skill=veteranus]
// Prints: swings (move, chain, who), outcomes (hit/block/parry/dodged/kicked/react), and every
// --every seconds a state line (distance, phases, hp, stamina, guard) for the main pair.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const seed = +arg("seed", 1), from = +arg("from", 0), to = +arg("to", 9999), every = +arg("every", 1.0);
const lines = [];
let C0 = null;
const short = (id) => (id === "player" ? "P" : id ? id.replace(/^opp\d+_/, "").replace(/^champ_/, "").slice(0, 6) : "-");
function logEvent(C, e) {
  const t = C.time;
  if (t < from || t > to) return;
  const T = t.toFixed(2).padStart(7);
  switch (e.type) {
    case "swing": lines.push(`${T} ${short(e.id)} ${e.upgrade ? "UPGRADE->" : "swing "}${e.move}${e.chain ? " c" + e.chain : ""} wu ${(+e.windupT).toFixed(2)}`); break;
    case "hit": lines.push(`${T}   HIT ${short(e.attacker)}->${short(e.target)} ${e.move || ""} ${e.damage} hp ${e.hp} ${e.react || ""}${e.leak ? " (leak)" : ""}`); break;
    case "block": lines.push(`${T}   block ${short(e.target)} stops ${short(e.attacker)} ${e.move || ""}`); break;
    case "parry": lines.push(`${T}   PARRY ${short(e.target)} parries ${short(e.attacker)} ${e.move || ""}`); break;
    case "dodged": lines.push(`${T}   evaded ${short(e.target)} evades ${short(e.attacker)} ${e.move || ""} (${e.rule || ""})`); break;
    case "dodge": lines.push(`${T}   step ${short(e.id)} ${e.step}`); break;
    case "kicked": lines.push(`${T}   KICK ${short(e.attacker)}->${short(e.target)} ${e.guarded ? "opens the guard" : "unguarded"}`); break;
    case "react": if (e.kind !== "flinch") lines.push(`${T}   ${short(e.id)} ${e.kind}${e.why ? "(" + e.why + ")" : ""} ${(+e.t).toFixed(2)}`); break;
    case "guard_break": lines.push(`${T}   GUARD BREAK ${short(e.id)}`); break;
    case "cancel": lines.push(`${T}   ${short(e.id)} feints (${e.move})`); break;
    case "clash": lines.push(`${T}   clash ${short(e.a)}/${short(e.b)}`); break;
    case "interrupt": lines.push(`${T}   ${short(e.attacker)} interrupts ${short(e.target)}`); break;
    case "death": lines.push(`${T} DEATH ${short(e.id)} by ${short(e.by)}`); break;
    case "parry_miss": lines.push(`${T}   ${short(e.id)} missed parry tap`); break;
    case "refused": break;
    default: break;
  }
}
function state(C, a, b) {
  const t = C.time;
  if (t < from || t > to) return;
  const d = Math.hypot(a.x - b.x, a.z - b.z);
  const f = (x) => `${short(x.id)} ${x.phase.slice(0, 4)}${x.react && x.phase === "stagger" ? "/" + x.react : ""} hp${Math.round(x.hp)} st${Math.round(x.stamina)}${x.blocking ? " G" : ""}`;
  lines.push(`${t.toFixed(2).padStart(7)} . d ${d.toFixed(2)} | ${f(a)} | ${f(b)}`);
}
if (arg("ai")) {
  const [a, b] = arg("ai").split(",");
  const { Combat, Brain } = M;
  const C = new Combat({ seed });
  const A = H.makeMan(M, a, { id: "player", team: 0, x: -14, z: 0, facing: Math.PI / 2 });
  const B = H.makeMan(M, b, { id: "foe", team: 1, x: 13, z: 0, facing: -Math.PI / 2 });
  C.add(A.f); C.add(B.f);
  const sk = arg("skill", "veteranus");
  const bA = new Brain(A.f, { skill: sk, style: A.style, seed: seed * 7 + 1, combat: C });
  const bB = new Brain(B.f, { skill: arg("skillB", sk), style: B.style, seed: seed * 13 + 2, combat: C });
  C.onEvent = (e) => logEvent(C, e);
  let next = 0;
  while (A.f.alive && B.f.alive && C.time < (M.REFEREE_S || 150)) {
    C.command(A.f, bA.update(H.DT)); C.command(B.f, bB.update(H.DT)); C.update(H.DT);
    if (C.time >= next) { state(C, A.f, B.f); next += every; }
  }
  lines.push(`END t ${C.time.toFixed(1)} ${A.f.alive ? a : "-"} ${B.f.alive ? b : "-"}`);
} else {
  const sets = { duel: await import(pathToFileURL(path.join(HERE, "personas.mjs")).href) };
  let persona;
  if (arg("cheap")) {
    // reuse sim_targets' scripts by importing it would start workers; a copy of the three used most
    const kind = arg("cheap");
    persona = { observe() {}, decide(obs, pad) {
      const p = obs.self; let f = null, d = 1e9;
      for (const x of obs.foes) { const dd = Math.hypot(x.x - p.x, x.z - p.z); if (dd < d) { d = dd; f = x; } }
      if (!f) return;
      const wx = (f.x - p.x) / d, wz = (f.z - p.z) / d, c = Math.cos(obs.lookYaw), s = Math.sin(obs.lookYaw);
      const st = (x, z) => { const mx = -(c * x - s * z) * (obs.invertStrafe ? -1 : 1), mz = s * x + c * z; pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38); pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38); };
      if (kind === "inclick") { st(wx, wz); if (d < 2 && p.canAttack()) pad.tap("KeyJ"); }
      if (kind === "heavyspam") { st(wx, wz); if (d < 2 && p.canAttack()) pad.tap("KeyK"); }
      if (kind === "backclick") { st(-wx, -wz); if (d < 2 && p.canAttack()) pad.tap("KeyJ"); }
    } };
  } else persona = sets.duel.makePersona(arg("persona", "duelist"), { seed, rules: arg("rules", "duel"), no: arg("no") ? arg("no").split(",") : [] });
  persona.intents = persona.intents || new Map(); persona.notes = persona.notes || [];
  // wrap: log events through a Combat prototype hook for this run only
  const origEmit = M.Combat.prototype.emit;
  M.Combat.prototype.emit = function (type, data) { const e = origEmit.call(this, type, data); C0 = this; logEvent(this, e); return e; };
  let next = 0;
  const origUpd = M.Combat.prototype.update;
  M.Combat.prototype.update = function (dt) {
    const r = origUpd.call(this, dt);
    const p = this.fighters.find((x) => x.id === "player");
    const foes = this.fighters.filter((x) => x.alive && p && x.team !== p.team);
    if (p && foes.length && this.time >= next) { const f = foes.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b)); state(this, p, f); next += every; }
    return r;
  };
  const r = H.runPersonaBout(M, persona, arg("bout", "v1"), seed);
  M.Combat.prototype.emit = origEmit; M.Combat.prototype.update = origUpd;
  lines.push(`END ${JSON.stringify({ won: r.won, end: r.end, fightS: r.fightS, hitsP: r.hitsP, hitsA: r.hitsA, exchanges: r.exchanges, firstHit: r.firstHit, verbs: r.mainVerbs })}`);
  if (persona.notes.length && arg("notes")) for (const n of persona.notes.slice(0, 80)) lines.push(`  note ${(n.t / 1000).toFixed(2)} ${n.msg}`);
}
console.log(lines.join("\n"));
