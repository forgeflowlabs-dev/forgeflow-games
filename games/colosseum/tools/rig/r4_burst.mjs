// r4_burst — the probe_combat 3-second burst duels, with the worst window's blows printed (round 4)
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.argv.find((x) => x.startsWith("--root="))?.slice(7) || path.resolve(HERE, "..", ".."));
const u = (p) => pathToFileURL(path.join(root, p)).href;
const { Combat, Fighter } = await import(u("runtime/sim/combat.js"));
const { Brain } = await import(u("runtime/sim/ai.js"));
const { ARMATURAE } = await import(u("runtime/data/weapons.js"));
const fromArmatura = (id, opts = {}) => { const a = ARMATURAE[id]; return new Fighter({ name: a.name, weapon: a.weapon, shield: a.shield, armour: a.armour, hp: a.hp, ...opts }); };
const DT = 1 / 60;
let worst = { v: 0 };
for (const [aId, bId, skill] of [["murmillo", "thraex", "veteranus"], ["provocator", "provocator", "legend"], ["dimachaerus", "secutor", "tiro"], ["secutor", "murmillo", "champion"]]) {
  for (let seed = 1; seed <= 5; seed++) {
    const c = new Combat({ seed });
    const A = c.add(fromArmatura(aId, { team: 0, x: -3, z: 0, facing: 0 }));
    const B = c.add(fromArmatura(bId, { team: 1, x: 3, z: 0, facing: Math.PI }));
    const ba = new Brain(A, { skill, style: ARMATURAE[aId].style, seed: seed * 7 + 1, combat: c });
    const bb = new Brain(B, { skill, style: ARMATURAE[bId].style, seed: seed * 13 + 2, combat: c });
    const ev = [];
    c.onEvent = (e) => { if (["hit", "swing", "parry", "block", "react", "ridden", "kicked", "clash"].includes(e.type)) ev.push(e); };
    const hpA = [], hpB = [];
    for (let t = 0; t < 60 && A.alive && B.alive; t += DT) { c.command(A, ba.update(DT)); c.command(B, bb.update(DT)); c.update(DT); hpA.push(Math.max(0, A.hp) / A.maxHp); hpB.push(Math.max(0, B.hp) / B.maxHp); }
    for (const [h, who] of [[hpA, A], [hpB, B]]) for (let i = 0; i < h.length; i++) { const v = h[i] - h[Math.min(h.length - 1, i + 180)]; if (v > worst.v) worst = { v, i, who: who.id, aId, bId, skill, seed, ev: ev.slice() }; }
  }
}
console.log(`worst ${(100 * worst.v).toFixed(1)}% on ${worst.who} (${worst.aId} v ${worst.bId} ${worst.skill} seed ${worst.seed}) from t=${(worst.i * DT).toFixed(2)}`);
for (const e of worst.ev) if (e.t >= worst.i * DT - 1.5 && e.t <= worst.i * DT + 3.2) console.log(JSON.stringify(e).slice(0, 220));
