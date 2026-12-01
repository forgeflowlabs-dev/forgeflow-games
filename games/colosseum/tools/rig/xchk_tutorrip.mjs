// xchk_tutorrip — is probe_combat's tutor-riposte check live? (checker only)
import { Combat, Fighter, FEEL } from "../../runtime/sim/combat.js";
import { Brain } from "../../runtime/sim/ai.js";
import { DUEL } from "../../runtime/data/weapons.js";
const run = (hp, flag, skill = "tutor") => { let taken = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const c = new Combat({ seed });
    const T = c.add(new Fighter({ team: 0, weapon: "rudis", x: 0, z: 0, facing: 0 }));
    const S = c.add(new Fighter({ team: 1, weapon: "rudis", x: 0, z: 1.4, facing: Math.PI, hp: 100 }));
    S.hp = hp; const b = new Brain(T, { skill, seed, combat: c });
    T._riposteT = flag ? DUEL.riposteWindow : FEEL.riposteWindow; T._riposteGrantT = 0.001; if (flag) T._duelRiposte = true;
    let att = false; for (let i = 0; i < 6 && !att; i++) { const cmd = b.update(1 / 60); if (cmd.attack) att = true; c.command(T, cmd); c.update(1 / 60); }
    if (att) taken++; }
  return taken; };
console.log(`as the probe sets it up (no _duelRiposte): tutor v 90% ${run(90, false)}, v 40% ${run(40, false)}; veteranus v 90% ${run(90, false, "veteranus")}`);
console.log(`with the duel-rules riposte flag: tutor v 90% ${run(90, true)}, v 40% ${run(40, true)}; veteranus v 90% ${run(90, true, "veteranus")}`);
