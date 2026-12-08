// xchk_wall — pins against the wall, ellipse excursions, jitter, on the candidate (checker only)
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(HERE, "..", "..");
const M = await H.loadRoot(root);
for (const persona of ["duelist", "masher", "kiter"]) for (const bout of ["t2", "v1", "p1", "c3", "k3", "v2"]) {
  let pin = 0, out = 0, rev = 0, minH = 9, n = 0, pinBouts = 0;
  for (let s = 1; s <= 15; s++) {
    const r = H.runPersonaBout(M, P.makePersona(persona, { seed: s, rules: "duel" }), bout, s);
    pin = Math.max(pin, r.maxPinnedS || 0); if ((r.maxPinnedS || 0) > 2.5) pinBouts++; out += r.outsideTicks || 0; rev = Math.max(rev, r.maxRevStreak || 0); minH = Math.min(minH, r.minHostile ?? 9); n++;
  }
  console.log(`${persona.padEnd(8)} ${bout}: max pinned ${pin.toFixed(2)} s (bouts > 2.5 s: ${pinBouts}/${n}); ticks outside the ellipse ${out}; longest push-reversal streak ${rev}; closest hostile men ${minH.toFixed(3)} m`);
}
