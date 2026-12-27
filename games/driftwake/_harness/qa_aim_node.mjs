// AIM AND CASTING: does the shot go where the marks say, and does every key
// press become a spell? Real controller, spells, enemies and boss fight.
// Guards faults measured 2026-12-27: locked bolts passing behind anything that
// chased a rider; the soft bracket marking a body the bolt ignored; a second key
// deleting the first spell; a boss worn down from outside his ring.
//   node --import ./_harness/node_three_register.mjs ./_harness/qa_aim_node.mjs
import { build, step, setSeed, setLevel, aimAt, input, DT, CD } from "./sim_world.mjs";
const { UNITS } = await import("../src/combat/enemies.js");
let pass = 0; const bad = [];
const check = (n, ok, d) => { if (ok) pass++; else bad.push(n); console.log((ok ? "PASS " : "FAIL ") + n + "  " + JSON.stringify(d ?? "")); };
const LV = { cold: 8, sand: 14, ash: 24 };
const quiet = () => { input.surf = false; input.moving = false; input.moveX = input.moveZ = 0; input.boltHeld = false; input.spellPressed = 0; input.lockPressed = false; };
function world(key, realm, z = 46) {
  quiet(); setSeed(5); const w = build(); w.noPacks = true; w.useLock = true; w.bosses.questGate = () => false;
  if (realm !== "cold") w.enterRealm(realm);
  setLevel(w, LV[realm]); w.character.position.set(60, w.terrain.heightAt(60, z), z);
  if (key) { const e = w.enemies; e.spawn(key, 60, 60, LV[realm]); w.i = 0; while (!e.alive[w.i]) w.i++; w.id = e.id[w.i];
    const s = w.registry.slot(w.id); w.registry.hp[s] = w.registry.hpMax[s] = 1e7; }
  return w;
}
/** Bolts that touched the marked body / bolts thrown. */
function shoot(key, realm, mode, secs, from = 14) {
  const w = world(key, realm, 60 - from), e = w.enemies, i = w.i, B = w.spells.bolt; let fired = 0, hits = 0;
  const f0 = B.fire.bind(B); B.fire = (...a) => { const r = f0(...a); if (r >= 0 && !a[8]) fired++; return r; };
  const d0 = w.registry.damage.bind(w.registry); w.registry.damage = (id, n, o) => { if (id === w.id && o && o.tag !== "test" && n > 0) hits++; return d0(id, n, o); };
  w.bot = () => { const c = w.character, p = c.position, d = Math.hypot(p.x - e.x[i], p.z - e.z[i]); c.health = c.healthMax;
    aimAt(w, e.x[i], e.y[i] + .7, e.z[i], 0); const ty = w.rig.yaw; w.lockOn.softAim = true;
    if (w.targeting.targetId !== w.id) w.lockOn._take(w.id);
    input.moving = true; input.sprint = true; input.surf = mode !== "foot"; input.moveX = 0; input.moveZ = 1; input.boltHeld = d < 26;
    if (mode === "foot") { input.moveX = Math.sin(w.t) > 0 ? 1 : -1; input.moveZ = d > 14 ? 1 : d < 8 ? -1 : 0; }
    // Held A/D under a lock, as a rider does it: the board keeps its circle.
    else { input.moveX = 1; input.moveZ = 0; } };
  for (let k = 0; k < secs / DT; k++) step(w); quiet(); return { fired, hits };
}
const keys = UNITS.filter((u, k) => u.tier < 5 && UNITS.findIndex((v) => v.key === u.key) === k);
for (const [mode, from] of [["foot", 14], ["orbit", 10], ["orbit", 15], ["orbit", 20]]) {
  const R = keys.map((u) => [u.key, shoot(u.key, u.realm, mode, 14, from)]); const f = R.reduce((a, r) => a + r[1].fired, 0), h = R.reduce((a, r) => a + r[1].hits, 0);
  const low = R.filter((r) => r[1].hits / Math.max(1, r[1].fired) < .5).map((r) => r[0] + " " + r[1].hits + "/" + r[1].fired);
  check(`locked bolts land, ${mode === "foot" ? "on foot" : "circling on the board from " + from + " m"}: 75% overall`, h / f >= .75, { rate: +(h / f).toFixed(2), under50: low });
}
{ // No lock: a bolt keeps the line it was thrown on.
  const w = world(null, "cold"), B = w.spells.bolt; const k = B.fire(60, 60, 46, 0, 0, 1, 21, 40, 1, 1); const vx = B.vx[k], vz = B.vz[k];
  for (let n = 0; n < 20; n++) B.update(DT); check("an unlocked bolt flies straight", B.home[k] === -1 && B.vx[k] === vx && B.vz[k] === vz, { vx, vz }); }
{ // A real hill is cover: a locked bolt thrown into a wall breaks on it, a low crest does not stop it.
  const w = world(null, "cold"), B = w.spells.bolt, T = B.ctx.terrain, h0 = T.heightAt; const wall = (H, rise) => { T.heightAt = (x, z) => Math.min(H, Math.max(0, (z - 50) * rise));
    B.guide = { pointOf: (id, o) => { o[0] = 60; o[1] = H + 1; o[2] = 66; return true; } }; const k = B.fire(60, 1.2, 46, 0, 0, 1, 21, 40, 0, 1); B.home[k] = 1; let n = 0; while (B.alive[k] && n++ < 60 && B.z[k] < 60) B.update(DT); const z = B.z[k]; if (B.alive[k]) B._terminate(k); return z; };
  B.assist = null; const crest = wall(2, .3), hill = wall(9, 3); T.heightAt = h0;
  check("a locked bolt clears a low crest and breaks on a hill", crest >= 60 && hill < 56, { crest: +crest.toFixed(1), hill: +hill.toFixed(1) }); }
{ // Every press answered, in order, and paid once each.
  const w = world(null, "cold"); w.spells.unlocked = new Set([1, 2, 3, 4, 5]); const c = w.character; c.mana = c.manaMax = 500; const log = [];
  for (const [n, s] of [["wave", w.spells.sweep], ["bloom", w.spells.blooms ? w.spells.blooms[0] : w.spells.bloom]]) { const t = s.trigger.bind(s); s.trigger = (...a) => { log.push([n, +w.t.toFixed(2)]); return t(...a); }; }
  step(w); const m0 = c.mana, cost = w.spells.manaCost(1) + w.spells.manaCost(3); w.spells.cast(1); step(w); step(w); w.spells.cast(3); const held = c.mana;
  for (let n = 0; n < 60; n++) { c.mana = Math.min(c.mana, 500); step(w); }
  check("a second key follows the first spell, never deletes it", log.length === 2 && log[0][0] === "wave" && log[1][0] === "bloom", log);
  check("the waiting spell is not charged until it starts", held > m0 - cost, { m0, held, cost });
  check("a key answers within 0.6 s", log[0] && log[0][1] <= .65, log[0]); }
{ // Out of the ring: he takes nothing. Back inside: he does. The real fight, the real guard.
  const w = world(null, "cold"); w.character.position.set(120, w.terrain.heightAt(120, 100), 100); step(w); w.bosses.spawnBoss("realm"); const b = w.bosses, F = b.fight, R = w.registry;
  const at = (r) => { w.character.position.set(b.ax + r, w.terrain.heightAt(b.ax + r, b.az), b.az); w.character.velocity.set(0, 0, 0); w.character.health = w.character.healthMax; };
  const R0 = F.def.arenaM; for (let n = 0; n < 60 / DT && F.mode !== "think"; n++) { at(12); step(w); }
  const took = (r) => { let d = 0; for (let n = 0; n < 30; n++) { at(r); step(w); const s = R.slot(F.id), h = R.hp[s]; R.damage(F.id, 5, { tag: "bolt" }); d += h - R.hp[s]; } return d; };
  const inn = took(12), out = took(R0 + 5); at(R0 + 12); const k = b.stats?.resets; let left = 0; for (let n = 0; n < 7 / DT; n++) { at(R0 + 12); step(w); if (!F.on) { left = 1; break; } }
  check("a boss cannot be worn down from outside his ring", inn > 20 && out === 0, { inside: +inn.toFixed(1), outside: out }); check("and walking off ends the fight within 7 s", left === 1); }
quiet(); console.log(bad.length ? "FAILED: " + bad.join(" | ") : `=== ${pass} / ${pass} aim checks PASS ===`); process.exit(bad.length ? 1 : 0);
