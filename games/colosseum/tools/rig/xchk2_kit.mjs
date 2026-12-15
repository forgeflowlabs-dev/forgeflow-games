// xchk2_kit — is the ruler's top ladder measured in a loincloth? (checker 2, 2026-12-01)
// sim_harness.runPersonaBout gives the persona `new Inventory()` on EVERY bout: gladius, no shield,
// no armour, no training. This plays the duelist and the novice with that starter kit and with a kit
// a player at that rank can own (scutum, galea, manica, ocreae), same seeds, same bouts.
//   node tools/rig/xchk2_kit.mjs [--seeds=40] [--bouts=v1,p4,c1,l2,l3]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(path.resolve(arg("root", path.resolve(HERE, "..", ".."))));
class Kitted extends M.Inventory {
  reset() {
    super.reset();
    this.gold = 5000;
    for (const a of ["galea", "manica", "ocreae"]) this.buy("armour", a);
    this.buy("shield", "scutum");
    this.equip("helmet", "galea"); this.equip("arm", "manica"); this.equip("legs", "ocreae"); this.equip("shield", "scutum");
  }
}
const MK = { ...M, Inventory: Kitted };
const seeds = +arg("seeds", 40);
for (const persona of arg("personas", "duelist,novice").split(",")) for (const b of arg("bouts", "v1,p4,c1,l2,l3").split(",")) {
  let a = 0, k = 0, ra = 0, rk = 0;
  for (let s = 1; s <= seeds; s++) {
    const r1 = H.runPersonaBout(M, P.makePersona(persona, { seed: s, rules: "duel" }), b, s);
    const r2 = H.runPersonaBout(MK, P.makePersona(persona, { seed: s, rules: "duel" }), b, s);
    a += r1.won; k += r2.won; ra += r1.won && r1.end === "referee"; rk += r2.won && r2.end === "referee";
  }
  console.log(`${persona.padEnd(8)} ${b}: starter kit ${a}/${seeds} (referee ${ra}); scutum+galea+manica+ocreae ${k}/${seeds} (referee ${rk})`);
}
