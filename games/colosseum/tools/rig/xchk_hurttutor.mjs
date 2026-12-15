// xchk_hurttutor — the dropped probe check, restated for the duel brain: does a hurt tutor run? (checker only)
import { Combat, Fighter } from "../../runtime/sim/combat.js";
import { Brain } from "../../runtime/sim/ai.js";
import { ARMATURAE } from "../../runtime/data/weapons.js";
const mk = (who, o) => { const d = ARMATURAE[who]; const f = new Fighter({ name: d.name, weapon: d.weapon, shield: d.shield, armour: d.armour, hp: d.hp, ...o }); f.armaturaId = who; return f; };
for (const skill of ["tutor", "veteranus"]) {
  let dFull = 0, dHurt = 0, n = 0, differ = 0, ticks = 0, attFull = 0, attHurt = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const run = (frac) => {
      const c = new Combat({ seed });
      const T = c.add(mk("paegniarius", { team: 1, x: 0, z: 3, facing: Math.PI }));
      const S = c.add(new Fighter({ team: 0, weapon: "rudis", x: 0, z: 0, facing: 0, hp: 100 }));
      T.hp = T.maxHp * frac;
      const b = new Brain(T, { skill, seed, combat: c });
      const out = []; let att = 0;
      for (let i = 0; i < 600; i++) { const cmd = b.update(1 / 60); c.command(T, cmd); c.command(S, { face: Math.atan2(T.x - S.x, T.z - S.z) }); c.update(1 / 60); out.push(Math.hypot(T.x - S.x, T.z - S.z)); if (cmd.attack) att++; }
      return { out, att };
    };
    const a = run(1), h = run(0.25);
    for (let i = 0; i < 600; i++) { dFull += a.out[i]; dHurt += h.out[i]; n++; if (Math.abs(a.out[i] - h.out[i]) > 1e-6) differ++; }
    attFull += a.att; attHurt += h.att;
  }
  console.log(`${skill}: mean distance to an idle student, full ${(dFull / n).toFixed(2)} m v on 25% health ${(dHurt / n).toFixed(2)} m; ticks that differ ${differ}/${n}; attack presses ${attFull} v ${attHurt}`);
}
