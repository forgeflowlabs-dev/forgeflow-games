// xchk4_det - same-process repeats (interleaved with other bouts) of persona, cheap and xchk4 bouts
import path from "node:path"; import { pathToFileURL, fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const X = await import(pathToFileURL(path.join(HERE, "xchk4_cheap.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const cells = [["duelist","v1",433],["novice","g4",437],["duelist","m1",441],["X:netbait","g4",445],["duelist","k2",449],["duelist","pit",451],["X:guardbait","l2",453],["masher","p3",455],["duelist","j2",457]];
const mk = (who, seed) => { if (who.startsWith("X:")) return X.makeX4(who.slice(2), seed, P); const q = P.makePersona(who, { seed, rules: "duel" }); q.intents = new Map(); q.notes = []; return q; };
const first = cells.map(([w, b, s]) => JSON.stringify(H.runPersonaBout(M, mk(w, s), b, s, { kit: "ladder" })));
let same = 0;
cells.slice().reverse().forEach(([w, b, s], i) => { const j = cells.length - 1 - i; const r = JSON.stringify(H.runPersonaBout(M, mk(w, s), b, s, { kit: "ladder" })); if (r === first[j]) same++; else console.log("DIFF", w, b, s); });
const ai1 = JSON.stringify(H.runAiBout(M, "retiarius", "murmillo", 77)), ai2 = JSON.stringify(H.runAiBout(M, "retiarius", "murmillo", 77));
const be1 = JSON.stringify(H.runBeastBout(M, "v3", 79)), be2 = JSON.stringify(H.runBeastBout(M, "v3", 79));
console.log(`same-process repeats (reverse order): ${same}/${cells.length}; ai pair ${ai1 === ai2}; beast ${be1 === be2}`);
for (const [i, [w, b, s]] of cells.entries()) { const r = JSON.parse(first[i]); console.log(w, b, s, "won", r.won, "end", r.end, "fightS", r.fightS, "waves", r.waves); }
