// xchk3_beast — discriminating test for S11 (in-memory override only, no runtime file edited).
// H: a man's blow on a beast goes through _applyHit, whose zone roll follows attacker.attackDir.
// The committed game's neutral click was DIR.HIGH (42% head, x2.1 on a beast); the duel moves set
// side / thrust lines (12-16% head). Override: a man's blow on a beast rolls its zone as a HIGH cut.
//   node tools/rig/xchk3_beast.mjs --root=. --seeds=50 --seedbase=200 --mode=base|high
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(path.resolve(arg("root", ".")));
const mode = arg("mode", "base");
if (mode === "high") {
  const orig = M.Combat.prototype._pickZone;
  const HIGH = M.DIR ? M.DIR.HIGH : "high";
  M.Combat.prototype._pickZone = function (dir, a, t) { return orig.call(this, t && t.isBeast && !a.isBeast ? HIGH : dir, a, t); };
}
const seeds = +arg("seeds", 50), sb = +arg("seedbase", 200);
for (const cell of arg("cells", "novice|t3,novice|g2,duelist|g2,novice|v3").split(",")) {
  const [who, bout] = cell.split("|");
  let w = 0;
  for (let s = sb + 1; s <= sb + seeds; s++) {
    const q = P.makePersona(who, { seed: s, rules: "duel" }); q.intents ||= new Map(); q.notes ||= [];
    if (H.runPersonaBout(M, q, bout, s, { kit: "ladder" }).won) w++;
  }
  console.log(`${mode} ${cell} ${w}/${seeds}`);
}
