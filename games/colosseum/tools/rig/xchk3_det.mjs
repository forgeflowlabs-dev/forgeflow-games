// xchk3_det - same-process repeats of persona and cheap bouts (determinism)
import path from "node:path"; import { pathToFileURL, fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const X = await import(pathToFileURL(path.join(HERE, "xchk3_cheap.mjs")).href);
const M = await H.loadRoot(path.resolve("."));
let same = 0, n = 0;
for (const [who, bout, seed] of [["duelist","v1",201],["novice","g4",207],["duelist","m1",213],["X:turtlekick","g4",305],["duelist","c3",211],["duelist","pit",203],["X:nethover","v1",305]]) {
  const mk = () => { if (who.startsWith("X:")) return X.makeX3(who.slice(2), seed, P); const q = P.makePersona(who, { seed, rules: "duel" }); q.intents = new Map(); q.notes = []; return q; };
  const a = JSON.stringify(H.runPersonaBout(M, mk(), bout, seed, { kit: "ladder" }));
  const b = JSON.stringify(H.runPersonaBout(M, mk(), bout, seed, { kit: "ladder" }));
  n++; if (a === b) same++; else console.log("DIFF", who, bout, seed);
  if (who === "duelist" && bout === "v1") console.log("duelist v1 201:", JSON.parse(a).won, JSON.parse(a).fightS);
}
console.log(`same-process repeats identical: ${same}/${n}`);
