// ENEMY THREAT: does every creature do something to a player who fights back, on
// foot and on the board? It guards the faults this file was written for: leaps
// that could never start, a poke whose timer stopped at zero, assassins that
// never struck a player facing them, and a field that could not touch a rider.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_threat_node.mjs
import { build, step, setSeed, setLevel, aimAt, input, DT } from "./sim_world.mjs";
const { UNITS } = await import("../src/combat/enemies.js");
let pass = 0; const bad = [];
const check = (n, ok, d) => { if (ok) pass++; else bad.push(n); console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d ?? "")); };
const LV = { cold: 8, sand: 14, ash: 24 };
function duel(key, realm, mode, secs, each) {
  setSeed(5); const w = build(); w.noPacks = true; w.bosses.questGate = () => false; if (realm !== "cold") w.enterRealm(realm);
  setLevel(w, LV[realm]); const e = w.enemies; e.spawn(key, 60, 60, LV[realm]);
  let i = 0; while (!e.alive[i]) i++; const s = w.registry.slot(e.id[i]); w.registry.hp[s] = w.registry.hpMax[s] = 1e7;
  w.character.position.set(60, w.terrain.heightAt(60, 46), 46); const o = { att: 0, lob: 0, hits: 0, maxStep: 0 };
  const a0 = e._startAttack.bind(e); e._startAttack = (...a) => { o.att++; return a0(...a); };
  const l0 = e._tryLob.bind(e); e._tryLob = (...a) => { const r = l0(...a); if (r) o.lob++; return r; };
  const h0 = e._hurtPlayer.bind(e); e._hurtPlayer = (...a) => { const c = w.character.health; h0(...a); if (w.character.health < c) o.hits++; };
  let n = 0, line = 0, px = e.x[i], pz = e.z[i];
  w.bot = () => { const c = w.character; c.health = c.healthMax; const p = c.position, d = Math.hypot(p.x - e.x[i], p.z - e.z[i]); n++;
    o.maxStep = Math.max(o.maxStep, Math.hypot(e.x[i] - px, e.z[i] - pz)); px = e.x[i]; pz = e.z[i];
    if (n % 60 === 1) w.registry.damage(e.id[i], 1, { tag: "bolt" });
    input.sprint = true; aimAt(w, e.x[i], e.y[i] + .7, e.z[i], .02); const ty = w.rig.yaw; input.moveX = 0; input.moveZ = 1; input.surf = mode !== "foot"; input.moving = true;
    if (mode === "foot") { input.moveX = Math.sin(w.t) > 0 ? 1 : -1; input.moveZ = d > 14 ? 1 : d < 8 ? -1 : 0; }
    else if (mode === "circle") w.rig.yaw = ty + (d > 14 ? 1 : 1.8); else { if (!line || d > 45) line = ty + .2; w.rig.yaw = line; }
    each && each(w, i, o); };
  for (let k = 0; k < secs / DT; k++) step(w); return { ...o, w, i };
}
const keys = UNITS.filter((u, k) => u.tier < 5 && UNITS.findIndex((v) => v.key === u.key) === k);
const T = keys.map((u) => ({ u, foot: duel(u.key, u.realm, "foot", 30), line: duel(u.key, u.realm, "line", 30), circle: duel(u.key, u.realm, "circle", 30) }));
const q = (m) => T.filter((t) => t[m].att + t[m].lob === 0).map((t) => t.u.key);
check("on foot: every creature attacks someone who keeps 8 m away and faces it", q("foot").length === 0, q("foot"));
check("on the board: every creature attacks a rider crossing its ground", q("line").length === 0, q("line"));
const sum = (m, f) => T.reduce((a, t) => a + t[m][f], 0); const heave = T.filter((t) => t.line.lob > 0);
const rate = (m) => heave.reduce((a, t) => a + t[m].hits, 0) / heave.reduce((a, t) => a + t[m].lob, 0);
check("a rider who holds the line is hit; one who carves is not", rate("line") > .5 && rate("circle") < .2, { line: rate("line").toFixed(2), circle: rate("circle").toFixed(2), heavers: heave.length });
const fast = T.map((t) => [t.u.key, +(t.line.maxStep / DT).toFixed(0)]).filter((a) => a[1] > 32 && !T.find((t) => t.u.key === a[0]).u.blinkM);
check("nothing teleports into a blow: every leap is travelled", fast.length === 0, fast);
{ const w = duel("glacierBrute", "cold", "line", 0).w; const e = w.enemies; let cut = 0, marks = 0, seen = 0;
  duel("glacierBrute", "cold", "line", 25, (w, i) => { const e = w.enemies, h = e.lobHaz[i]; if (h >= 0 && e.stateT[i] > .2) { seen++; w.registry.stunUntil[w.registry.slot(e.id[i])] = w.registry.time + .3; cut = 1; } else if (cut) { cut = 0; for (let k = 0; k < 32; k++) marks += w.hazards.state[k] ? 1 : 0; } });
  check("stunned before the release: the mark goes with it", seen > 0 && marks === 0, { seen, marks }); }
console.log(bad.length ? "FAILED: " + bad.join(" | ") : `=== ${pass} / ${pass} threat checks PASS ===`); process.exit(bad.length ? 1 : 0);
