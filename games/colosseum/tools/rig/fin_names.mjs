// Finish lane: the opponent of a card is the same man on every try (mercy says "he fought yesterday").
// node fin_names.mjs  -> for a few cards, the opponents' names over five tries with different seeds
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot } from "./sim_harness.mjs";
const M = await loadRoot(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
const out = {};
for (const id of ["t2", "g1", "g4", "v1", "p1"]) {
  const def = M.LADDER.find((d) => d.id === id); out[id] = [];
  for (let k = 0; k < 5; k++) { const m = new M.Match({ def, inventory: new M.Inventory(), seed: 1000 + k * 7919, mercy: Math.min(3, k) }); m.start(); out[id].push(m.spawned.filter((s) => s.role !== "player" && s.role !== "ally").map((s) => s.fighter.name).join("+")); }
}
console.log(JSON.stringify(out, null, 1));
