// v72 FIXER: v72_same.mjs's check on the HUNTS (the beast 'dodged' emit gained `since` / `beast`): the same bouts
// on the pre-fix tree (--base) and the working tree, records byte-identical, and run twice on the new tree.
// node v72fix_same_beast.mjs --base=<dir holding runtime/>
import path from "node:path"; import crypto from "node:crypto"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const base = path.resolve(arg("base")), root = path.resolve(arg("root", path.join(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const FP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);
const MB = await H.loadRoot(base), MN = await H.loadRoot(root);
const cases = [];
for (const b of ["t3", "g2", "v3", "c2"]) for (let s = 1; s <= 4; s++) {
  cases.push({ c: `novice@easy|${b}|${s}`, run: (M) => { const p = P.makePersona("novice", { seed: s, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || []; return H.runPersonaBout(M, p, b, s, { kit: "ladder", difficulty: "easy" }); } });
  cases.push({ c: `walkclick|${b}|${s}`, run: (M) => H.runPersonaBout(M, FP.PLAYERS.walkclick(s * 31), b, s * 1000, { kit: "ladder", difficulty: "easy" }) });
}
let same = 0, rep = 0; const diffs = []; const hB = crypto.createHash("sha256"), hN = crypto.createHash("sha256");
for (const k of cases) {
  const a = JSON.stringify(k.run(MB)), b = JSON.stringify(k.run(MN)), c = JSON.stringify(k.run(MN));
  hB.update(a); hN.update(b);
  if (a === b) same++; else diffs.push({ c: k.c, a: a.slice(0, 200), b: b.slice(0, 200) });
  if (b === c) rep++; else diffs.push({ c: k.c, why: "new!=new" });
}
console.log(JSON.stringify({ bouts: cases.length, identicalToBase: `${same}/${cases.length}`, deterministicRepeat: `${rep}/${cases.length}`, hashBase: hB.digest("hex").slice(0, 16), hashNew: hN.digest("hex").slice(0, 16), diffs: diffs.slice(0, 4) }, null, 1));
process.exit(diffs.length ? 1 : 0);
