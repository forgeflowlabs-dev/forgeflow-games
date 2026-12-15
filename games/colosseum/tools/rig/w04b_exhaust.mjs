// Seconds for a masher (attacks whenever the sim lets him) to fall below the
// exhaustion line, per weapon: landing every blow on a man at the rest floor,
// and swinging at the air. The same measurement tools/probe_combat.mjs asserts.
//   node tools/rig/w04b_exhaust.mjs [sica=11,rudis=11]     (trial stamina costs, not written anywhere)
import { Combat, Fighter, FEEL } from "../../runtime/sim/combat.js";
import { WEAPONS, movesOf } from "../../runtime/data/weapons.js";
const DT = 1 / 60;
for (const kv of (process.argv[2] || "").split(",").filter(Boolean)) { const [k, v] = kv.split("="); WEAPONS[k].stamina = +v; }
const masher = (withTarget, weapon, seconds = 40) => {
  const c = new Combat({ seed: 6 });
  const m = c.add(new Fighter({ team: 0, weapon, x: 0, z: 0, facing: 0, hp: 300 }));
  if (withTarget) c.add(new Fighter({ team: 1, weapon: "gladius", x: 0, z: 1.3, facing: Math.PI, hp: 100000 }));
  let at = null;
  for (let i = 0; i < 60 * seconds; i++) {
    c.command(m, { attack: m.canAttack(), attackDir: WEAPONS[weapon].dirs[0], face: 0 });
    c.update(DT);
    if (at === null && m.stamina < FEEL.exhaustedThreshold) at = c.time;
  }
  return at;
};
for (const w of Object.values(WEAPONS)) {
  const h = masher(true, w.id), a = masher(false, w.id);
  console.log(`${w.id.padEnd(12)} stamina ${String(w.stamina).padStart(4)}  chains ${movesOf(w).length > 1 ? "yes" : "no "}  hitting a man ${h === null ? "never" : h.toFixed(2) + " s"}   at the air ${a === null ? "never" : a.toFixed(2) + " s"}`);
}
