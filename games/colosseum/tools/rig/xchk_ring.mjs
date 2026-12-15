// xchk_ring — in group bouts, do waiting enemies hold the 3.0-3.5 m ring? (checker only; spec 7.1 / W13)
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const oU = M.Combat.prototype.update;
for (const bout of ["g3", "v2", "p1", "c3", "k2", "k3"]) {
  let n = 0, close = 0, attackers2 = 0, ticks = 0;
  M.Combat.prototype.update = function (dt) {
    const r = oU.call(this, dt);
    const p = this.fighters.find((f) => f.id === "player");
    if (p && p.alive) {
      const hs = this.fighters.filter((f) => f.alive && f.team !== p.team && !f.isBeast);
      if (hs.length >= 2) {
        ticks++;
        const d = (f) => Math.hypot(f.x - p.x, f.z - p.z);
        hs.sort((a, b) => d(a) - d(b));
        const busy = (f) => f.phase === "windup" || f.phase === "active";
        if (hs.filter((f) => busy(f) && d(f) < 3).length >= 2) attackers2++;
        for (const f of hs.slice(1)) if (!busy(f)) { n++; if (d(f) < 2.5) close++; }
      }
    }
    return r;
  };
  for (let s = 1; s <= 15; s++) H.runPersonaBout(M, P.makePersona("duelist", { seed: s, rules: "duel" }), bout, s);
  console.log(`${bout}: waiting enemies inside 2.5 m of the player ${(100 * close / Math.max(1, n)).toFixed(1)}% of samples (spec: >= 2.5 m in 90%); ticks with 2+ enemies winding up on him within 3 m ${(100 * attackers2 / Math.max(1, ticks)).toFixed(1)}%`);
}
M.Combat.prototype.update = oU;
