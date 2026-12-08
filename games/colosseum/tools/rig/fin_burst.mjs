// Finish lane: probe_combat's "worst 3 s" duels (4 pairs x 5 seeds, the probe's own setup), with the hits inside
// every window over a line, so the cause of a burst can be read. node fin_burst.mjs [line=0.33]
import { Combat, Fighter } from "../../runtime/sim/combat.js";
import { Brain } from "../../runtime/sim/ai.js";
import { ARMATURAE } from "../../runtime/data/weapons.js";
const fromArmatura = (id, opts = {}) => { const a = ARMATURAE[id]; return new Fighter({ name: a.name, weapon: a.weapon, shield: a.shield, armour: a.armour, hp: a.hp, ...opts }); };   // probe_combat.mjs's own
const DT = 1 / 60, line = +(process.argv[2] || 0.33);
const rows = [];
for (const [aId, bId, skill] of [["murmillo", "thraex", "veteranus"], ["provocator", "provocator", "legend"], ["dimachaerus", "secutor", "tiro"], ["secutor", "murmillo", "champion"]]) {
  for (let seed = 1; seed <= 5; seed++) {
    const c = new Combat({ seed });
    const A = c.add(fromArmatura(aId, { team: 0, x: -3, z: 0, facing: 0 }));
    const B = c.add(fromArmatura(bId, { team: 1, x: 3, z: 0, facing: Math.PI }));
    const ba = new Brain(A, { skill, style: ARMATURAE[aId].style, seed: seed * 7 + 1, combat: c });
    const bb = new Brain(B, { skill, style: ARMATURAE[bId].style, seed: seed * 13 + 2, combat: c });
    const hits = [];
    c.onEvent = (e) => { if (e.type === "hit" || e.type === "ridden") hits.push({ t: +c.time.toFixed(2), ...e, tgtSt: e.target ? +(c.get(e.target).stamina).toFixed(0) : null, tgtPh: e.target ? c.get(e.target).phase : null }); };
    const hp = { [A.id]: [], [B.id]: [] };
    for (let t = 0; t < 60 && A.alive && B.alive; t += DT) { c.command(A, ba.update(DT)); c.command(B, bb.update(DT)); c.update(DT); hp[A.id].push(Math.max(0, A.hp) / A.maxHp); hp[B.id].push(Math.max(0, B.hp) / B.maxHp); }
    for (const [id, h] of Object.entries(hp)) {
      let w = 0, at = 0; for (let i = 0; i < h.length; i++) { const d = h[i] - h[Math.min(h.length - 1, i + 180)]; if (d > w) { w = d; at = i; } }
      if (w > line) rows.push({ pair: `${aId}-${bId} ${skill} s${seed}`, victim: id, worst: +(100 * w).toFixed(1), from: +(at * DT).toFixed(2), maxHp: c.get(id).maxHp, hits: hits.filter((x) => x.target === id && x.t >= at * DT - 0.05 && x.t <= at * DT + 3.05).map((x) => x.type === "ridden" ? `RIDDEN ${x.full}->${x.took}` : `${x.t} ${x.move} ${x.zone} ${x.damage} raw ${x.raw} react ${x.react} st ${x.tgtSt} ${x.tgtPh}`) });
    }
  }
}
for (const r of rows.sort((a, b) => b.worst - a.worst)) console.log(JSON.stringify(r));
