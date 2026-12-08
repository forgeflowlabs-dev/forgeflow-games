// r4_why — round 4 diagnosis: where the damage comes from, both ways, on the kit ladder.
// For each landed blow: who, which move, the victim's state when the blow STARTED (phase, guard,
// spent, reeling) and when it LANDED; and how each side's blows ended (hit / block / parry /
// evaded / whiff / kick_whiff / clash).   node tools/rig/r4_why.mjs --cells=duelist|v1,novice|g1 --seeds=20
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const M = await H.loadRoot(root);
const seeds = +arg("seeds", 20), s0 = +arg("seedbase", 1);
for (const c of String(arg("cells")).split(",")) {
  const [who, bout] = c.split("|");
  const dmg = { P: {}, AI: {} }, out = { P: {}, AI: {} };
  const origEmit = M.Combat.prototype.emit;
  const start = new Map();
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  M.Combat.prototype.emit = function (type, data) {
    const e = origEmit.call(this, type, data);
    const pl = this.get("player");
    if (!pl) return e;
    const side = (id) => (id === "player" ? "P" : "AI");
    if (type === "swing" && !e.upgrade) {
      const a = this.get(e.id), v = e.id === "player" ? this.fighters.find((f) => f.alive && f.team !== pl.team) : pl;
      if (v) start.set(e.id, `${v.phase}${v.blocking ? "+G" : ""}${v.stamina < 15 ? "+spent" : ""}${v.phase === "stagger" ? "/" + v.react : ""}`);
      add(out[side(e.id)], "thrown " + e.move, 1);
    }
    if (type === "swing" && e.upgrade) add(out[side(e.id)], "thrown heavy(upgrade)", 1);
    if (type === "hit" && (e.attacker === "player" || e.target === "player")) {
      const v = this.get(e.target);
      add(dmg[side(e.attacker)], `${e.move.padEnd(8)} started on ${start.get(e.attacker) || "?"} | landed on ${v.phase}${v.phase === "stagger" ? "/" + v.react : ""}`, e.damage);
      add(out[side(e.attacker)], "hit", 1);
    }
    if ((type === "block" || type === "parry" || type === "dodged") && (e.attacker === "player" || e.target === "player")) add(out[side(e.attacker)], type + " " + (e.move || ""), 1);
    if (type === "kick_whiff" && (e.attacker === "player" || e.target === "player")) add(out[side(e.attacker)], "kick_whiff", 1);
    if (type === "kicked" && e.guarded && (e.attacker === "player" || e.target === "player")) add(out[side(e.attacker)], "kick opened guard", 1);
    if (type === "clash" && (e.a === "player" || e.b === "player")) add(out.P, "clash", 1);
    if (type === "parry_miss") add(out[side(e.id)], "parry_miss", 1);
    if (type === "cancel") add(out[side(e.id)], "feint", 1);
    if (type === "swing_hold") add(out[side(e.id)], "delayed blow", 1);
    return e;
  };
  let wins = 0, len = 0;
  for (let s = s0; s < s0 + seeds; s++) {
    const p = who.startsWith("cheap:") ? CP.makeCheap(who.slice(6), s, P) : P.makePersona(who, { seed: s, rules: "duel" });
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    const r = H.runPersonaBout(M, p, bout, s, { kit: arg("kit", "ladder") });
    if (r.won) wins++; len += r.fightS || 0;
  }
  M.Combat.prototype.emit = origEmit;
  console.log(`== ${c}: ${wins}/${seeds} won, mean ${(len / seeds).toFixed(0)} s (per bout below)`);
  for (const sd of ["P", "AI"]) {
    const tot = Object.values(dmg[sd]).reduce((a, b) => a + b, 0);
    console.log(`  ${sd} damage dealt ${(tot / seeds).toFixed(1)}/bout:`);
    for (const [k, v] of Object.entries(dmg[sd]).sort((a, b) => b[1] - a[1]).slice(0, 9)) console.log(`    ${(v / seeds).toFixed(1).padStart(6)}  ${k}`);
    console.log(`  ${sd} blows: ` + Object.entries(out[sd]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / seeds).toFixed(1)}`).join(", "));
  }
}
