// r4_waves — how far a persona gets in a survival / group bout (round 4, fourth pass): wave reached,
// hp left when each wave began, time.   node tools/rig/r4_waves.mjs --persona=duelist --bout=p3 --seeds=10
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(path.resolve(arg("root", path.resolve(HERE, "..", ".."))));
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const hist = {};
for (let s = 1; s <= +arg("seeds", 10); s++) {
  const p = P.makePersona(arg("persona", "duelist"), { seed: s, rules: "duel" }); p.intents = new Map(); p.notes = [];
  const r = H.runPersonaBout(M, p, arg("bout", "p3"), s, { kit: "ladder" });
  hist[r.waves] = (hist[r.waves] || 0) + 1;
  console.log(`seed ${s}: won ${r.won} end ${r.end} waves ${r.waves} t ${r.fightS} hitsP ${r.hitsP} hitsA ${r.hitsA}`);
}
console.log("waves reached:", JSON.stringify(hist));
