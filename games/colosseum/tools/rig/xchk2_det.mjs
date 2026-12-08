// xchk2_det — the card's worker-thread records v the same bouts replayed here (checker 2)
//   node tools/rig/xchk2_det.mjs <card.json.gz>
import fs from "node:fs"; import zlib from "node:zlib"; import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const card = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])));
const k = (r) => JSON.stringify([r.won, r.end, r.fightS, r.swingsP, r.hitsP, r.hitsA, r.worst3s, r.exchanges, r.firstHit, r.leadChanges]);
let same = 0, diff = 0; const bad = [];
for (const [p, b] of [["duelist", "v1"], ["novice", "t2"], ["masher", "c1"], ["duelist", "p1"], ["duelist", "l3"], ["audit", "g4"], ["kiter", "k1"], ["turtle", "m1"]]) for (const s of [3, 150, 250]) {
  const rec = (card.ladderRecs.upgraded[`${p}|${b}`] || []).find((r) => r.seed === s); if (!rec) continue;
  const r = H.runPersonaBout(M, P.makePersona(p, { seed: s, rules: "duel" }), b, s);
  k(r) === k(rec) ? same++ : (diff++, bad.push(`${p}|${b}|${s}`));
}
for (const [sc, b] of [["parryfish", "v1"], ["inclick", "g4"], ["runrecover", "m1"]]) for (const s of [7, 207]) {
  const rec = (card.cheap[`${sc}|${b}`] || []).find((r) => r.seed === s); if (!rec) continue;
  const r = H.runPersonaBout(M, CP.makeCheap(sc, s, P), b, s);
  k(r) === k(rec) ? same++ : (diff++, bad.push(`${sc}|${b}|${s}`));
}
console.log(`replayed in the main thread v the card's worker records: ${same} identical, ${diff} different ${bad.join(" ")}`);
console.log(`bouts on the card: ${card.ladder.length}; ladder cells with records: ${Object.keys(card.ladderRecs.upgraded).length}; empty cells: ${Object.entries(card.ladderRecs.upgraded).filter(([, v]) => !v.length).map(([k2]) => k2).join(" ") || "none"}`);
