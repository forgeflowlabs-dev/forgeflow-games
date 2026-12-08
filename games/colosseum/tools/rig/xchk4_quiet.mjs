// xchk4_quiet - longest no-blow stretch (sim_harness maxQuiet: hostiles within 4 m, blows within reach) per bout
import path from "node:path"; import { pathToFileURL, fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const X = await import(pathToFileURL(path.join(HERE, "xchk4_cheap.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
for (const cell of process.argv.slice(2)) {
  const [script, bout] = cell.split("|"); const qs = []; let ref = 0, q10 = 0, sw = 0, hp = 0, ha = 0;
  for (let s = 401; s <= 420; s++) { const r = H.runPersonaBout(M, X.makeX4(script, s, P), bout, s, { kit: "ladder" }); qs.push(r.maxQuiet || 0); if (r.end === "referee") ref++; if ((r.maxQuiet || 0) >= 10) q10++; sw += r.swingsP; hp += r.hitsP; ha += r.hitsA; }
  qs.sort((a, b) => a - b);
  console.log(`${cell}: referee ${ref}/20, bouts with a >=10 s quiet stretch ${q10}/20, median maxQuiet ${qs[10].toFixed(1)} s, max ${qs[19].toFixed(1)} s; per bout P swings ${(sw/20).toFixed(1)} P hits ${(hp/20).toFixed(1)} AI hits ${(ha/20).toFixed(1)}`);
}
