// v72 (2026-12-08): THE MOMENTS DO NOT TOUCH THE FIGHT. Plays the same bouts on two roots (the v71 tree
// copied before this lane = --base, and the working tree = --root) and once more on the working tree, and
// compares every record the harness returns (who won, how it ended, the fight's length, every blow counted,
// damage, verbs, the AI's feints/holds/steps ...): base v new must be byte-identical (the lane only adds
// events / fields / an observer), and new v new again must be identical (determinism).
//   node tools/rig/v72_same.mjs --base=<dir holding runtime/> [--root=<dir>] [--seeds=3]
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const base = path.resolve(arg("base"));
const seeds = +arg("seeds", 3);
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const FP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);
const MB = await H.loadRoot(base), MN = await H.loadRoot(root);
const bouts = ["t2", "t4", "g1", "v1", "m1"];
const cases = [];
for (const b of bouts) for (let s = 1; s <= seeds; s++) {
  cases.push({ c: `novice@easy|${b}`, b, run: (M) => { const p = P.makePersona("novice", { seed: s, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || []; return H.runPersonaBout(M, p, b, s, { kit: "ladder", difficulty: "easy" }); } });
  cases.push({ c: `duelist|${b}`, b, run: (M) => { const p = P.makePersona("duelist", { seed: s, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || []; return H.runPersonaBout(M, p, b, s, { kit: "ladder" }); } });
  cases.push({ c: `duelist@easy|${b}`, b, run: (M) => { const p = P.makePersona("duelist", { seed: s, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || []; return H.runPersonaBout(M, p, b, s, { kit: "ladder", difficulty: "easy" }); } });
  cases.push({ c: `crit:walkclick|${b}`, b, run: (M) => H.runPersonaBout(M, FP.PLAYERS.walkclick(s * 31), b, s * 1000, { kit: "ladder", difficulty: "easy" }) });
}
let sameBase = 0, sameRepeat = 0; const diffs = [];
const hB = crypto.createHash("sha256"), hN = crypto.createHash("sha256");
for (const k of cases) {
  const a = JSON.stringify(k.run(MB)), b = JSON.stringify(k.run(MN)), c = JSON.stringify(k.run(MN));
  hB.update(a); hN.update(b);
  if (a === b) sameBase++; else diffs.push({ c: k.c, why: "base!=new", a: a.slice(0, 300), b: b.slice(0, 300) });
  if (b === c) sameRepeat++; else diffs.push({ c: k.c, why: "new!=new" });
}
console.log(JSON.stringify({ base, root, bouts: cases.length, identicalToBase: `${sameBase}/${cases.length}`, deterministicRepeat: `${sameRepeat}/${cases.length}`,
  hashBase: hB.digest("hex").slice(0, 16), hashNew: hN.digest("hex").slice(0, 16), diffs: diffs.slice(0, 5) }, null, 1));
process.exit(diffs.length ? 1 : 0);
