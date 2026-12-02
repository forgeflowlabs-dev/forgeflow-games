// node tools/rig/nf_burst.mjs — new-fight lane: replays probe_combat's 20 AI duels (the honest-brain
// block) and prints the worst 3-second health loss with the events inside that window (a timeline
// to read before moving a rule number).
import { Combat, Fighter, PHASE } from "../../runtime/sim/combat.js";
import { Brain } from "../../runtime/sim/ai.js";
import { ARMATURAE, mobility } from "../../runtime/data/weapons.js";
const DT = 1 / 60;
function fromArmatura(id, opts = {}) {
  const a = ARMATURAE[id];
  return new Fighter({ name: a.name, weapon: a.weapon, shield: a.shield, armour: a.armour, hp: a.hp, ...opts });   // (exactly as probe_combat builds them)
}
let worst = { v: 0 };
for (const [aId, bId, skill] of [["murmillo", "thraex", "veteranus"], ["provocator", "provocator", "legend"], ["dimachaerus", "secutor", "tiro"], ["secutor", "murmillo", "champion"]]) {
  for (let seed = 1; seed <= 5; seed++) {
    const c = new Combat({ seed });
    const A = c.add(fromArmatura(aId, { team: 0, x: -3, z: 0, facing: 0 }));
    const B = c.add(fromArmatura(bId, { team: 1, x: 3, z: 0, facing: Math.PI }));
    const ba = new Brain(A, { skill, style: ARMATURAE[aId].style, seed: seed * 7 + 1, combat: c });
    const bb = new Brain(B, { skill, style: ARMATURAE[bId].style, seed: seed * 13 + 2, combat: c });
    const ev = [], hp = { [A.id]: [], [B.id]: [] };
    c.onEvent = (e) => ev.push({ t: +c.time.toFixed(2), ...e });
    for (let t = 0; t < 60 && A.alive && B.alive; t += DT) {
      c.command(A, ba.update(DT)); c.command(B, bb.update(DT)); c.update(DT);
      hp[A.id].push(Math.max(0, A.hp) / A.maxHp); hp[B.id].push(Math.max(0, B.hp) / B.maxHp);
    }
    for (const [id, h] of Object.entries(hp)) for (let i = 0; i < h.length; i++) {
      const v = h[i] - h[Math.min(h.length - 1, i + 180)];
      if (v > worst.v) worst = { v, id, i, seed, pair: `${aId}-${bId} ${skill}`, ev };
    }
  }
}
const t0 = worst.i * DT;
console.log(`worst ${(100 * worst.v).toFixed(1)}% to ${worst.id} in ${worst.pair} seed ${worst.seed} from ${t0.toFixed(2)} s`);
for (const e of worst.ev) if (e.t >= t0 - 1.5 && e.t <= t0 + 3.2) {
  const { t, type, ...r } = e; const keep = {};
  for (const k of ["id", "attacker", "target", "move", "damage", "kind", "why", "dur", "step", "dist", "guarded", "rule", "leak", "zone"]) if (r[k] !== undefined) keep[k] = r[k];
  console.log(t, type, JSON.stringify(keep));
}
