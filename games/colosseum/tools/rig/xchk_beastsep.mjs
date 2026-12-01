// xchk_beastsep — the dropped man/beast separation check, run on the candidate (checker only)
import { Combat, Fighter } from "../../runtime/sim/combat.js";
const c = new Combat({ seed: 3 });
const a1 = c.add(new Fighter({ team: 0, x: 0, z: 0 })), a2 = c.add(new Fighter({ team: 0, x: 0, z: 0.5 }));
const bst = c.add(new Fighter({ team: 1, x: 5, z: 0, isBeast: true })), man = c.add(new Fighter({ team: 0, x: 5, z: 0.5 }));
c.update(1 / 60);
console.log(`allies ${Math.hypot(a2.x - a1.x, a2.z - a1.z).toFixed(4)} m (radii ${(a1.radius + a2.radius).toFixed(4)}); man-beast ${Math.hypot(man.x - bst.x, man.z - bst.z).toFixed(4)} m (radii ${(man.radius + bst.radius).toFixed(4)})`);
